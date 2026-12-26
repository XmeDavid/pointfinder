import { useCallback, useMemo, useEffect, useState, useRef } from "react";
import { Map as MapGL, Marker, Source, Layer } from "react-map-gl/maplibre";
import type { LayerProps } from "react-map-gl/maplibre";
import type { Feature, FeatureCollection, Point } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import type {
  BroadcastBase,
  BroadcastTeam,
  BroadcastLocation,
} from "@/lib/api/broadcast";
import { computeBounds } from "@/lib/map-utils";
import { BasePin } from "@/components/map/BasePin";
import { getResolvedStyleUrl, getDefaultCenter } from "@/lib/tile-sources";
import type { MapRef } from "react-map-gl/maplibre";
import { lightColorValues } from "@/generated/colorValues";
import { useTranslation } from "react-i18next";
import { baseState, type ProgressTally } from "../tally";

/** Room around the outer bases, as a share of the shorter side, so their names stay on the map. */
const EDGE = 0.13;
const STALE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

// Cluster colors matching iOS/Android
const CLUSTER_COLOR_SMALL = lightColorValues["status.checkedIn"];
const CLUSTER_COLOR_MEDIUM = lightColorValues["action.primaryStrong"];
const CLUSTER_COLOR_LARGE = lightColorValues["status.pending"];
const CLUSTER_STROKE = "#ffffff";
const STALE_STROKE = "#9ca3af";

const BROADCAST_SOURCE_ID = "broadcast-team-locations";

const broadcastClusterCircle: LayerProps = {
  id: "broadcast-cluster-circle",
  type: "circle",
  filter: ["has", "point_count"],
  paint: {
    "circle-radius": ["step", ["get", "point_count"], 16, 5, 22, 10, 28],
    "circle-color": [
      "step",
      ["get", "point_count"],
      CLUSTER_COLOR_SMALL,
      5,
      CLUSTER_COLOR_MEDIUM,
      10,
      CLUSTER_COLOR_LARGE,
    ],
    "circle-stroke-width": 2,
    "circle-stroke-color": CLUSTER_STROKE,
  },
};

const broadcastClusterCount: LayerProps = {
  id: "broadcast-cluster-count",
  type: "symbol",
  filter: ["has", "point_count"],
  layout: {
    "text-field": ["get", "point_count_abbreviated"],
    "text-size": ["step", ["get", "point_count"], 14, 5, 16, 10, 18],
    "text-font": ["Open Sans Bold", "Arial Unicode MS Bold"],
    "text-allow-overlap": true,
    "text-ignore-placement": true,
  },
  paint: {
    "text-color": "#ffffff",
  },
};

const broadcastIndividualPoint: LayerProps = {
  id: "broadcast-individual-point",
  type: "circle",
  filter: ["!", ["has", "point_count"]],
  paint: {
    "circle-radius": 11,
    "circle-color": ["get", "color"],
    "circle-opacity": ["case", ["==", ["get", "stale"], true], 0.4, 0.9],
    "circle-stroke-width": 3,
    "circle-stroke-color": [
      "case",
      ["==", ["get", "stale"], true],
      STALE_STROKE,
      CLUSTER_STROKE,
    ],
  },
};

interface Props {
  bases: BroadcastBase[];
  teams: BroadcastTeam[];
  locations: BroadcastLocation[];
  tally: ProgressTally;
  tileSource?: string;
}

export function BroadcastMap({ bases, teams, locations, tally, tileSource }: Props) {
  const { t } = useTranslation();
  const mapRef = useRef<MapRef>(null);

  const teamMap = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>();
    teams.forEach((t) => map.set(t.id, { name: t.name, color: t.color }));
    return map;
  }, [teams]);

  // Latest location per team
  const latestByTeam = useMemo(() => {
    const map = new Map<string, BroadcastLocation>();
    locations.forEach((loc) => {
      const existing = map.get(loc.teamId);
      if (!existing) {
        map.set(loc.teamId, loc);
        return;
      }
      const currentTs = Date.parse(loc.updatedAt) || 0;
      const existingTs = Date.parse(existing.updatedAt) || 0;
      if (currentTs > existingTs) {
        map.set(loc.teamId, loc);
      }
    });
    return Array.from(map.values());
  }, [locations]);

  const fallback = getDefaultCenter(tileSource);
  const bounds = useMemo(() => computeBounds(bases), [bases]);

  // The camera belongs to the page: nobody can reach a projector to pan it.
  const showAllBases = useCallback(() => {
    const map = mapRef.current;
    if (!map || !bounds) return;
    const { clientWidth, clientHeight } = map.getContainer();
    const room = Math.min(clientWidth, clientHeight) * EDGE;
    map.fitBounds(bounds, { padding: { top: room + 40, bottom: room, left: room, right: room }, maxZoom: 16, duration: 0 });
  }, [bounds]);
  useEffect(showAllBases, [showAllBases]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const teamLocationGeojson = useMemo((): FeatureCollection => {
    const features: Feature<Point>[] = [];
    for (const loc of latestByTeam) {
      const team = teamMap.get(loc.teamId);
      if (!team) continue;
      const isStale = now - (Date.parse(loc.updatedAt) || 0) > STALE_THRESHOLD_MS;
      features.push({
        type: "Feature",
        properties: {
          teamId: loc.teamId,
          teamName: team.name,
          color: team.color || CLUSTER_COLOR_SMALL,
          stale: isStale,
        },
        geometry: {
          type: "Point",
          coordinates: [loc.lng, loc.lat],
        },
      });
    }
    return { type: "FeatureCollection", features };
  }, [latestByTeam, teamMap, now]);

  return (
    <div className="relative h-full overflow-hidden">
      <MapGL
        ref={mapRef}
        initialViewState={bounds ? { bounds, fitBoundsOptions: { padding: Math.min(innerWidth, innerHeight) * EDGE, maxZoom: 16 } } : { longitude: fallback.lng, latitude: fallback.lat, zoom: 13 }}
        style={{ width: "100%", height: "100%" }}
        mapStyle={getResolvedStyleUrl(tileSource, true)}
        scrollZoom={false}
        dragPan={false}
        dragRotate={false}
        touchZoomRotate={false}
        doubleClickZoom={false}
        keyboard={false}
        attributionControl={{ compact: true }}
        onLoad={showAllBases}
        onResize={showAllBases}
      >
        <Source
          id={BROADCAST_SOURCE_ID}
          type="geojson"
          data={teamLocationGeojson}
          cluster={true}
          clusterRadius={50}
          clusterMaxZoom={14}
        >
          <Layer {...broadcastClusterCircle} />
          <Layer {...broadcastClusterCount} />
          <Layer {...broadcastIndividualPoint} />
        </Source>

        {bases.map((base) => {
          const done = tally.byBase.get(base.id) ?? 0;
          return (
            <Marker key={base.id} longitude={base.lng} latitude={base.lat} anchor="bottom">
              <div className="relative origin-bottom lg:scale-[1.3] 2xl:scale-[1.7]">
                <BasePin state={baseState(base.id, tally, teams.length)} text={`${done}/${teams.length}`} progress={teams.length ? done / teams.length : 0} size="lg" className="block" />
                <span className="absolute left-1/2 top-full hidden mt-0.5 max-w-40 -translate-x-1/2 truncate rounded-md bg-card/95 px-1.5 py-0.5 text-[13px] font-semibold leading-tight text-foreground lg:block">{base.name}</span>
              </div>
            </Marker>
          );
        })}
      </MapGL>
      {bases.length > 0 && (
        <p className="absolute left-4 top-4 rounded-md bg-card/95 px-3 py-1.5 text-xs font-medium lg:left-6 lg:top-6 lg:text-lg">
          {t("live.baseLegend", { total: teams.length })}
        </p>
      )}
    </div>
  );
}

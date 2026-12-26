import { useCallback, useEffect, useState } from "react";
import { AttributionControl, Marker, type MapRef } from "react-map-gl/maplibre";
import { GameMap } from "@/components/map/GameMap";
import { BasePin } from "@/components/map/BasePin";
import { pinWidths } from "@/components/map/basePinState";
import { getResolvedStyleUrl } from "@/components/map/tileSources";
import type { ExploreGameResponse } from "@pointfinder/api";

/** Shared map and semantic markers, with published locations only. */
export function ExperienceMap({
  games,
  selectedId,
  onSelect,
  center = [-8.85, 40.086],
  zoom = 11,
}: {
  games: ExploreGameResponse[];
  selectedId?: string;
  onSelect: (game: ExploreGameResponse) => void;
  center?: [number, number];
  zoom?: number;
}) {
  const [dark, setDark] = useState(() =>
    document.documentElement.classList.contains("dark"),
  );
  const [map, setMap] = useState<MapRef | null>(null);
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setDark(document.documentElement.classList.contains("dark")),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);
  const handleMap = useCallback((ref: MapRef | null) => setMap(ref), []);
  const [longitude, latitude] = center;
  useEffect(() => {
    map?.jumpTo({ center: [longitude, latitude], zoom });
  }, [map, longitude, latitude, zoom]); // Center changes come from explicit location selection.
  return (
    <GameMap
      initialCenter={center}
      initialZoom={zoom}
      mapStyle={getResolvedStyleUrl("voyager", dark)}
      onMapRef={handleMap}
    >
      <AttributionControl position="bottom-left" compact />
      {games
        .filter((game) => game.lat !== null && game.lng !== null)
        .map((game) => {
          const selected = selectedId === game.gameId;
          const width = pinWidths[selected ? "lg" : "md"];
          return (
            <Marker
              key={game.gameId}
              longitude={game.lng!}
              latitude={game.lat!}
              anchor="bottom"
              style={{ zIndex: selected ? 2 : 1 }}
            >
              <button
                type="button"
                className="relative block cursor-pointer rounded-full outline-none before:absolute before:-inset-x-1.5 before:-inset-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                style={{ width, height: width * 1.25 }}
                aria-label={game.title}
                aria-pressed={selected}
                onClick={() => onSelect(game)}
              >
                <BasePin
                  state="ready"
                  selected={selected}
                  label={game.place}
                  className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2"
                />
              </button>
            </Marker>
          );
        })}
    </GameMap>
  );
}

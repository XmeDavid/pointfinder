import { useMemo, useEffect, useLayoutEffect, useState, useRef, useCallback } from 'react'
import { Source, Layer, Marker, useMap } from 'react-map-gl/maplibre'
import type { LayerProps } from 'react-map-gl/maplibre'
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl'
import { useTranslation } from 'react-i18next'
import type { TeamLocation, Team } from '@/types'
import type { Base } from '@/types/base'
import { dataColors } from '@/generated/colorValues'
import { shortAge } from '@/components/status/shortAge'
import { TeamFlag } from './TeamFlag'
import { FLAG_HEIGHT, labelBox, pinBox, placeFlags, type AnchoredBox } from './mapLayout'
import { useMapView } from './useMapView'

const STALE_THRESHOLD_MS = 5 * 60 * 1000 // 5 minutes
const STALE_TICK_MS = 30_000 // re-evaluate staleness every 30 s

export const TEAM_LOCATIONS_SOURCE_ID = 'team-locations'
export const CLUSTER_CIRCLE_LAYER_ID = 'team-cluster-circle'
export const INDIVIDUAL_POINT_LAYER_ID = 'team-individual-point'

/** The ground under a group. Its count and teams are drawn above it, readable on any map style. */
const clusterCircleLayer: LayerProps = {
  id: CLUSTER_CIRCLE_LAYER_ID,
  type: 'circle',
  filter: ['has', 'point_count'],
  paint: {
    'circle-radius': 6,
    'circle-color': dataColors.statusNotVisited,
    'circle-stroke-width': 2,
    'circle-stroke-color': dataColors.white,
  },
}

const individualPointLayer: LayerProps = {
  id: INDIVIDUAL_POINT_LAYER_ID,
  type: 'circle',
  filter: ['!', ['has', 'point_count']],
  paint: {
    'circle-radius': 6,
    'circle-color': ['get', 'color'],
    'circle-opacity': ['case', ['==', ['get', 'stale'], true], 0.4, 1],
    'circle-stroke-width': 2,
    'circle-stroke-color': [
      'case',
      ['==', ['get', 'stale'], true],
      dataColors.statusNotVisited,
      dataColors.white,
    ],
  },
}

type PlayerProps = { teamId: string; playerId: string; updatedAt: number }
/** Players the map currently draws as one: a lone player, or a group standing close together. */
interface Group { key: string; lng: number; lat: number; players: PlayerProps[]; clusterId?: number }

interface TeamMarkersProps {
  locations: TeamLocation[]
  teams: Team[]
  onTeamClick?: (teamId: string) => void
  /** Disable cluster-tap-to-zoom and point click (e.g. for broadcast). */
  interactive?: boolean
  /** Flags keep clear of these bases. */
  bases?: Base[]
  /** Pixels on the right that a panel covers; flags turn away from it. */
  coveredRight?: number
  /** Where the flags are, so that names of bases can give way. */
  onLayout?: (flags: AnchoredBox[]) => void
}

/** What the map groups together at this zoom, read back from its own clustering. */
function useGroups(all: Group[]): Group[] {
  const { current: map } = useMap()
  const [groups, setGroups] = useState<Group[]>([])
  useEffect(() => {
    if (!map) return
    const instance = map.getMap()
    let active = true
    let last = ''
    let latest = 0
    const read = async () => {
      const turn = ++latest
      const source = instance.getSource(TEAM_LOCATIONS_SOURCE_ID) as GeoJSONSource | undefined
      if (!source || !instance.getLayer(CLUSTER_CIRCLE_LAYER_ID)) return
      const seen = new Map<string, Group>()
      const pending: Promise<void>[] = []
      for (const { geometry, properties } of instance.queryRenderedFeatures({ layers: [CLUSTER_CIRCLE_LAYER_ID, INDIVIDUAL_POINT_LAYER_ID] })) {
        const [lng, lat] = (geometry as GeoJSON.Point).coordinates
        const clusterId = properties.cluster_id as number | undefined
        const key = clusterId == null ? properties.playerId as string : `cluster-${clusterId}`
        if (seen.has(key)) continue
        const group: Group = { key, lng, lat, clusterId, players: clusterId == null ? [properties as PlayerProps] : [] }
        seen.set(key, group)
        if (clusterId != null) {
          pending.push(source.getClusterLeaves(clusterId, properties.point_count as number, 0)
            .then((leaves) => { group.players = leaves.map((leaf) => leaf.properties as PlayerProps) }))
        }
      }
      try {
        await Promise.all(pending)
      } catch {
        // A group can dissolve while its members are being read. A settled map draws no more, so ask again.
        if (active) update()
        return
      }
      const next = JSON.stringify([...seen.values()])
      if (active && turn === latest && next !== last) {
        last = next
        setGroups([...seen.values()])
      }
    }
    // Groups change while the map zooms and when players move; reading a few times a second is plenty.
    let timer = 0
    const update = () => {
      timer ||= window.setTimeout(() => { timer = 0; void read() }, 200)
    }
    instance.on('render', update)
    update()
    return () => {
      active = false
      window.clearTimeout(timer)
      instance.off('render', update)
    }
  }, [map])
  return map ? groups : all
}

export function TeamMarkers({
  locations,
  teams,
  onTeamClick,
  interactive = true,
  bases,
  coveredRight = 0,
  onLayout,
}: TeamMarkersProps) {
  const { t, i18n } = useTranslation()
  const { map, view } = useMapView()
  const callbackRef = useRef(onTeamClick)
  useLayoutEffect(() => {
    callbackRef.current = onTeamClick
  })

  const teamMap = useMemo(() => {
    const m = new Map<string, Team>()
    teams.forEach((t) => m.set(t.id, t))
    return m
  }, [teams])

  // Tick-based timestamp so staleness updates every 30 s instead of every render
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), STALE_TICK_MS)
    return () => clearInterval(id)
  }, [])

  const geojson = useMemo((): GeoJSON.FeatureCollection<GeoJSON.Point> => {
    const features: GeoJSON.Feature<GeoJSON.Point>[] = []
    for (const loc of locations) {
      const team = teamMap.get(loc.teamId)
      if (!team) continue
      const updatedAt = new Date(loc.updatedAt).getTime()
      features.push({
        type: 'Feature',
        properties: {
          teamId: loc.teamId,
          playerId: loc.playerId,
          displayName: loc.displayName,
          teamName: team.name,
          color: team.color || dataColors.legacyFallback,
          updatedAt,
          stale: now - updatedAt > STALE_THRESHOLD_MS,
        },
        geometry: {
          type: 'Point',
          coordinates: [loc.lng, loc.lat],
        },
      })
    }
    return { type: 'FeatureCollection', features }
  }, [locations, teamMap, now])

  const groups = useGroups(useMemo(() => geojson.features.map(({ geometry, properties }) => (
    { key: properties!.playerId, lng: geometry.coordinates[0], lat: geometry.coordinates[1], players: [properties as PlayerProps] }
  )), [geojson]))

  /** One flag per team, at its freshest position. Players of one team standing together count as one position. */
  const flags = useMemo(() => {
    const best = new Map<string, { group: Group; updatedAt: number }>()
    for (const group of groups) {
      const [first] = group.players
      if (!first || !teamMap.has(first.teamId) || group.players.some((p) => p.teamId !== first.teamId)) continue
      const updatedAt = Math.max(...group.players.map((p) => p.updatedAt))
      if (updatedAt > (best.get(first.teamId)?.updatedAt ?? 0)) best.set(first.teamId, { group, updatedAt })
    }
    return teams.flatMap((team) => {
      const found = best.get(team.id)
      if (!found) return []
      const age = now - found.updatedAt > STALE_THRESHOLD_MS ? shortAge(now - found.updatedAt, i18n.language) : undefined
      return [{ team, age, lng: found.group.lng, lat: found.group.lat }]
    })
  }, [groups, teamMap, teams, now, i18n.language])

  const crowds = useMemo(() => groups.filter((g) => new Set(g.players.map((p) => p.teamId)).size > 1), [groups])

  const placed = useMemo(() => {
    const at = (place: { lng: number; lat: number }) => map?.project([place.lng, place.lat]) ?? { x: place.lng * 1e5, y: place.lat * -1e5 }
    const pins = (bases ?? []).filter((b) => b.lat != null && b.lng != null)
      .map((b) => ({ id: b.id, ...pick(at(b)), width: 32, label: b.name, priority: 0 }))
    const positions = flags.map((flag) => ({ id: flag.team.id, ...pick(at(flag)), text: flag.age ? `${flag.team.name} ${flag.age}` : flag.team.name }))
    const discs = crowds.map((crowd) => ({ x: at(crowd).x - 30, y: at(crowd).y - 14, w: 60, h: 28 }))
    // Only a preference: a team outside the picture keeps its name for when the organizer pans there.
    const edges = map ? [{ x: -1e4, y: -1e4, w: 1e4, h: 2e4 }, { x: map.getContainer().clientWidth - coveredRight, y: -1e4, w: 1e4, h: 2e4 }] : []
    return placeFlags(positions, [...pins.map(pinBox), ...discs], pins.map(labelBox), edges).map((spot, i) => ({ ...flags[i], ...spot, origin: positions[i] }))
    // `view` stands for the map's zoom and angle, which `map` itself does not show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, view, bases, flags, crowds, coveredRight])

  const reported = useRef('')
  useEffect(() => {
    const boxes = [
      ...placed.map(({ box, origin, lng, lat }) => ({ ...box, x: Math.round(box.x - origin.x), y: Math.round(box.y - origin.y), lng, lat })),
      ...crowds.map(({ lng, lat }) => ({ x: -30, y: -14, w: 60, h: 28, lng, lat })),
    ]
    const signature = JSON.stringify(boxes)
    if (signature === reported.current) return
    reported.current = signature
    onLayout?.(boxes)
  }, [placed, crowds, onLayout])
  useEffect(() => () => {
    reported.current = ''
    onLayout?.([])
  }, [onLayout])

  const zoomInto = useCallback((clusterId: number, center: [number, number]) => {
    const instance = map?.getMap()
    const source = instance?.getSource(TEAM_LOCATIONS_SOURCE_ID) as GeoJSONSource | undefined
    void source?.getClusterExpansionZoom(clusterId).then((zoom) => {
      instance!.flyTo({ center, zoom, duration: 500 })
    })
  }, [map])

  // Register click handlers on the underlying MapLibre map for cluster expansion
  // and individual-point taps.
  useEffect(() => {
    if (!interactive || !map) return

    const mapInstance = map.getMap()

    const onClusterClick = (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0]
      if (!feature) return
      const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates
      zoomInto(feature.properties?.cluster_id as number, [lng, lat])
    }

    const onPointClick = (e: MapLayerMouseEvent) => {
      const feature = e.features?.[0]
      if (!feature) return
      const teamId = feature.properties?.teamId as string | undefined
      if (teamId) callbackRef.current?.(teamId)
    }

    const setCursor = () => {
      mapInstance.getCanvas().style.cursor = 'pointer'
    }
    const resetCursor = () => {
      mapInstance.getCanvas().style.cursor = ''
    }

    mapInstance.on('click', CLUSTER_CIRCLE_LAYER_ID, onClusterClick)
    mapInstance.on('click', INDIVIDUAL_POINT_LAYER_ID, onPointClick)
    mapInstance.on('mouseenter', CLUSTER_CIRCLE_LAYER_ID, setCursor)
    mapInstance.on('mouseleave', CLUSTER_CIRCLE_LAYER_ID, resetCursor)
    mapInstance.on('mouseenter', INDIVIDUAL_POINT_LAYER_ID, setCursor)
    mapInstance.on('mouseleave', INDIVIDUAL_POINT_LAYER_ID, resetCursor)

    return () => {
      mapInstance.off('click', CLUSTER_CIRCLE_LAYER_ID, onClusterClick)
      mapInstance.off('click', INDIVIDUAL_POINT_LAYER_ID, onPointClick)
      mapInstance.off('mouseenter', CLUSTER_CIRCLE_LAYER_ID, setCursor)
      mapInstance.off('mouseleave', CLUSTER_CIRCLE_LAYER_ID, resetCursor)
      mapInstance.off('mouseenter', INDIVIDUAL_POINT_LAYER_ID, setCursor)
      mapInstance.off('mouseleave', INDIVIDUAL_POINT_LAYER_ID, resetCursor)
    }
  }, [interactive, map, zoomInto])

  return (
    <>
      <Source
        id={TEAM_LOCATIONS_SOURCE_ID}
        type="geojson"
        data={geojson}
        cluster={true}
        clusterRadius={50}
        clusterMaxZoom={14}
      >
        <Layer {...clusterCircleLayer} />
        <Layer {...individualPointLayer} />
      </Source>
      {placed.map(({ team, age, lng, lat, side, pole, named }) => (
        <Marker
          key={team.id}
          longitude={lng}
          latitude={lat}
          anchor="bottom"
          style={{ zIndex: 3 }}
          className="hover:!z-[5] focus-within:!z-[5]"
          onClick={(e) => {
            e.originalEvent.stopPropagation()
            if (interactive) onTeamClick?.(team.id)
          }}
        >
          <TeamFlag name={team.name} color={team.color || dataColors.legacyFallback} age={age} side={side} height={pole + FLAG_HEIGHT} named={named} interactive={interactive} />
        </Marker>
      ))}
      {crowds.map(({ key, lng, lat, clusterId, players }) => {
        const members = teams.filter((team) => players.some((p) => p.teamId === team.id))
        const names = members.map((team) => team.name).join(', ')
        return (
          <Marker
            key={key}
            longitude={lng}
            latitude={lat}
            style={{ zIndex: 3 }}
            onClick={(e) => {
              e.originalEvent.stopPropagation()
              if (interactive) zoomInto(clusterId!, [lng, lat])
            }}
          >
            <button
              type="button"
              data-testid={`team-${key}`}
              aria-label={t('mapPage.playersTogether', { count: players.length, teams: names })}
              title={names}
              className="relative flex h-7 min-w-7 cursor-pointer items-center gap-1.5 rounded-full border-2 border-card bg-foreground px-2 font-display text-sm font-bold tabular-nums text-background shadow-panel outline-none before:absolute before:-inset-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {players.length}
              <span className="flex -space-x-1" aria-hidden>
                {members.slice(0, 4).map((team) => <span key={team.id} className="h-3 w-3 rounded-full border border-foreground" style={{ backgroundColor: team.color }} />)}
              </span>
            </button>
          </Marker>
        )
      })}
    </>
  )
}

const pick = ({ x, y }: { x: number; y: number }) => ({ x, y })

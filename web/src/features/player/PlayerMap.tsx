import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import Map, { Layer, Marker, Source, type MapRef } from 'react-map-gl/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import { LocateFixed } from 'lucide-react'
import { getMapCredits, Button, TeamLocationMarker, buttonVariants, cn, getResolvedStyleUrl } from '@/components'
import { useMapCamera } from '@/components/map/useMapCamera'
import { useAuth } from '@/app/player/services'
import { usePlayerGame } from '@/features/player/usePlayerGame'
import { useTeamLocation } from '@/features/player/useTeamLocation'
import { useIsDark } from '@/hooks/useIsDark'
import { nextStop, openEntries, type Logbook } from '@/features/player/logbook'
import { CHECK_IN_RADIUS_FILL_LAYER_ID, CHECK_IN_RADIUS_LINE_LAYER_ID, CHECK_IN_RADIUS_SOURCE_ID, radiusCollection } from '@/features/player/mapShapes'
import { isNative } from '@/platform'
import { lightColorValues } from '@/generated/colorValues'
import { BaseCard } from './components/BaseCard'
import { BaseRouteNotice } from './components/BaseRouteNotice'
import { EndScreen } from './components/EndScreen'
import { IntroductionPrompt } from './components/IntroductionPrompt'
import { MapLegend } from './components/MapLegend'
import { Notice } from './components/Notice'
import { PlayerHeader } from './components/PlayerHeader'
import { PlayerPins, usePinLooks } from './components/PlayerPins'
import { usePlayerTour } from './components/PlayerTour'
import { SyncBanner } from './components/SyncBanner'
import { UnverifiedAccountNotice } from './components/UnverifiedAccountNotice'
import { useBaseScan } from './components/useBaseScan'

const RADIUS_FILL = { id: CHECK_IN_RADIUS_FILL_LAYER_ID, type: 'fill' as const, paint: { 'fill-color': lightColorValues['status.checkedIn'], 'fill-opacity': 0.08 } }
const RADIUS_LINE = { id: CHECK_IN_RADIUS_LINE_LAYER_ID, type: 'line' as const, paint: { 'line-color': lightColorValues['status.checkedIn'], 'line-width': 1.5, 'line-opacity': 0.5 } }

/** MapLibre drops the animation by itself for people who ask for reduced motion. */
const MOVE = 500

/**
 * The player's home. The map is the game: every visible base with its name, the team's own position,
 * and one card that always knows the next useful thing to do.
 */
export default function PlayerMap() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const auth = useAuth()
  const routed = useLocation().state as { baseId?: string } | null
  const startTour = usePlayerTour((s) => s.start)
  const tourActive = usePlayerTour((s) => s.index !== null)
  const game = usePlayerGame()
  const scan = useBaseScan()
  const mapRef = useRef<MapRef | null>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const camera = useMapCamera(mapRef, auth.kind === 'player' ? `player:${auth.playerId}:${auth.gameId}` : undefined)
  const fitted = useRef(false)
  const playerGameKey = auth.kind === 'player' ? `${auth.playerId}:${auth.gameId}` : ''
  useEffect(() => { fitted.current = false }, [playerGameKey])
  const [selected, setSelected] = useState<string | null>(routed?.baseId ?? null)
  const [endedMap, setEndedMap] = useState(false)
  const dark = useIsDark()
  const status = game.snapshot?.game.status ?? (auth.kind === 'player' ? auth.gameStatus : 'setup')
  const live = status === 'live'
  const location = useTeamLocation(game.gameId, live)

  const open = useMemo(() => openEntries(game.logbook), [game.logbook])
  // Hidden location bases arrive as geofence-only rows and must never be drawn.
  const radiusData = useMemo(
    () => radiusCollection(open.filter((e) => e.view.checkInMethod === 'LOCATION').map((e) => ({ baseId: e.baseId, lat: e.view.lat, lng: e.view.lng, radiusM: e.view.checkInRadiusM ?? 15 }))),
    [open],
  )
  const methods = useMemo(() => new Set((game.data?.bases ?? []).map((b) => b.checkInMethod ?? 'NFC')), [game.data])
  const next = live ? nextStop({ logbook: game.logbook, data: game.data, teamId: game.teamId, route: game.route, fix: location.fix }) : null
  const picked = open.find((e) => e.baseId === selected) ?? null
  const shown = picked ?? next?.entry ?? null
  const { looks, layout } = usePinLooks(mapRef, open, shown?.baseId ?? null, next?.entry.baseId ?? null)
  const tileSource = game.snapshot?.game.tileSource ?? (auth.kind === 'player' ? auth.tileSource : null)
  const mapSource = tileSource === 'osm-classic' ? 'osm' : tileSource
  const styleUrl = getResolvedStyleUrl(mapSource, dark)

  /** The part of the map no panel covers: under the header and above the card, or beside both on a wide screen. */
  const padding = useCallback(() => {
    const wide = window.matchMedia('(min-width: 768px)').matches
    return { top: wide ? 80 : 130, right: 60, bottom: wide ? 60 : (sheet.current?.offsetHeight ?? 220) + 40, left: wide ? 440 : 60 }
  }, [])

  const fitToBases = useCallback(() => {
    const map = mapRef.current
    if (!map || open.length === 0) return
    const lngs = open.map((e) => e.view.lng)
    const lats = open.map((e) => e.view.lat)
    if (open.length === 1) map.flyTo({ center: [lngs[0]!, lats[0]!], zoom: 16, duration: MOVE })
    else map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: padding(), maxZoom: 17, duration: MOVE })
  }, [open, padding])

  useEffect(() => {
    if (!camera.ready || camera.hasCamera || fitted.current || open.length === 0 || !mapRef.current) return
    fitted.current = true
    fitToBases()
  }, [open, fitToBases, camera.ready, camera.hasCamera])

  function show(point: { lat: number; lng: number }, zoom?: number) {
    const { top, right, bottom, left } = padding()
    mapRef.current?.easeTo({ center: [point.lng, point.lat], zoom, offset: [(left - right) / 2, (top - bottom) / 2], duration: MOVE })
  }

  /** Moves the map only when the base would sit under a panel. */
  function pick(baseId: string) {
    setSelected(baseId)
    const map = mapRef.current
    const base = open.find((e) => e.baseId === baseId)
    if (!map || !base) return
    const { x, y } = map.project([base.view.lng, base.view.lat])
    const { clientWidth, clientHeight } = map.getContainer()
    const edge = padding()
    if (x < edge.left || x > clientWidth - edge.right || y < edge.top || y > clientHeight - edge.bottom) show(base.view)
  }

  function showNext() {
    const target = game.route?.enabled ? open.find((e) => e.view.sequenceNumber === game.route.nextRequiredBaseNumber) ?? next?.entry : next?.entry
    setSelected(target?.baseId ?? null)
    if (target) show(target.view)
  }

  if (auth.kind !== 'player') return null
  if (scan.scanner) return scan.scanner

  const gameName = game.snapshot?.game.name ?? auth.gameName
  const header = <PlayerHeader gameName={gameName} teamName={auth.teamName} summary={game.logbook?.summary} tour={status !== 'ended'} />
  const sync = <SyncBanner fromCache={game.fromCache} pending={game.pending} needsAuth={game.needsAuth} onRetry={(id) => void game.retry(id)} onDiscard={(id) => void game.discard(id)} />

  if (status === 'ended' && !endedMap) {
    return (
      <div className="safe-gutter flex min-h-dvh flex-col gap-4 bg-background pt-[calc(var(--safe-top)+8px)] text-foreground">
        {header}
        {sync}
        <EndScreen gameId={auth.gameId} stateVersion={game.snapshot?.stateVersion ?? 0} teamName={auth.teamName} logbook={game.logbook} onShowMap={() => setEndedMap(true)} />
      </div>
    )
  }

  const nextHidden = typeof game.route?.nextRequiredBaseNumber === 'number' && !open.some((e) => e.view.sequenceNumber === game.route.nextRequiredBaseNumber)
  const native = isNative()

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[var(--pf-color-surface-map)] text-foreground">
      <Map
        key={playerGameKey}
        ref={(r) => { mapRef.current = r; if (r && camera.ready && !camera.hasCamera && !fitted.current && open.length) { fitted.current = true; fitToBases() } }}
        initialViewState={{ longitude: open[0]?.view.lng ?? -8.87, latitude: open[0]?.view.lat ?? 40.09, zoom: 14 }}
        mapStyle={styleUrl}
        style={{ width: '100%', height: '100%' }}
        attributionControl={false}
        onClick={() => setSelected(null)}
        onMoveStart={camera.onMoveStart}
        onMove={layout}
        onMoveEnd={camera.onMoveEnd}
        onLoad={() => { camera.onLoad(); layout() }}
      >
        {radiusData.features.length > 0 && (
          <Source id={CHECK_IN_RADIUS_SOURCE_ID} type="geojson" data={radiusData}>
            <Layer {...RADIUS_FILL} />
            <Layer {...RADIUS_LINE} />
          </Source>
        )}
        <PlayerPins open={open} selected={shown?.baseId ?? null} next={next?.entry.baseId ?? null} looks={looks} onSelect={pick} />
        {location.fix && (
          <Marker longitude={location.fix.lng} latitude={location.fix.lat} anchor="center">
            <TeamLocationMarker heading={location.heading} />
          </Marker>
        )}
      </Map>

      <div className="safe-gutter pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-col gap-2 pt-[calc(var(--safe-top)+8px)] md:max-w-[26rem]">
        {header}
        {!tourActive && live && <IntroductionPrompt onStart={startTour} />}
        <UnverifiedAccountNotice />
        <div className="pointer-events-auto" data-tour="player-sync">{sync}</div>
        {live && nextHidden && <BaseRouteNotice route={game.route} logbook={game.logbook} />}
        {scan.error && <Notice tone="destructive" className="pointer-events-auto shadow-overlay">{scan.error}</Notice>}
        {game.error && !game.logbook && <Notice tone="destructive" className="pointer-events-auto shadow-overlay">{game.error.message}</Notice>}
        {live && location.status === 'denied' && (methods.has('LOCATION')
          ? <Notice tone="warning" className="pointer-events-auto shadow-overlay" data-testid="player-map-location-warning">{t('location.basesWontUnlock')}</Notice>
          : <Notice tone="warning" className="pointer-events-auto shadow-overlay">{t('map.locationOff')}</Notice>)}
      </div>

      <div ref={sheet} className="safe-gutter pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col gap-2 pb-[calc(var(--safe-bottom)+12px)] md:max-w-[26rem]">
        <div className="flex items-end justify-between gap-2">
          <MapLegend credits={getMapCredits(mapSource, dark)} />
          <Button variant="outline" className="pointer-events-auto ml-auto h-11 w-11 shrink-0 bg-card p-0 shadow-overlay" data-tour="player-locate" aria-label={t('map.locate')} onClick={() => (location.fix ? show(location.fix, 16) : fitToBases())}>
            <LocateFixed className="h-5 w-5" aria-hidden />
          </Button>
        </div>
        {shown ? (
          <BaseCard
            entry={shown} reason={next && shown.baseId === next.entry.baseId ? next.reason : undefined}
            route={game.route} fix={location.fix} nearest={!!location.fix} live={live} onShowNext={showNext}
            scan={native && live ? { tag: methods.has('NFC') ? scan.tapTag : undefined, code: methods.has('QR') ? scan.scanCode : undefined } : {}}
          />
        ) : game.logbook && <QuietCard status={status} logbook={game.logbook} onEnd={() => setEndedMap(false)} />}
      </div>
    </div>
  )
}

/** The card when there is no base to point at: not started, over, none yet, or nothing left but reviews. */
function QuietCard({ status, logbook, onEnd }: { status: string; logbook: Logbook; onEnd: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { summary } = logbook
  const [title, hint] = status === 'setup' ? [t('next.setup'), t('next.setupHint')]
    : status === 'ended' ? [t('next.ended'), null]
      : summary.total === 0 ? [t('map.noBases'), t('next.noneHint')]
        : [t('next.allVisited'), summary.submitted > 0 ? t('next.waitingReview', { count: summary.submitted }) : t('next.allVisitedHint')]
  return (
    <section className="pointer-events-auto flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-overlay" data-testid="player-quiet-card">
      <div>
        <p className="font-display text-xl font-bold leading-tight">{title}</p>
        {hint && <p className="mt-1 text-base text-muted-foreground">{hint}</p>}
      </div>
      {status === 'ended' ? <Button size="lg" onClick={onEnd}>{t('next.result')}</Button>
        : status === 'live' && summary.total > 0 && <Link to="/list" className={cn(buttonVariants({ size: 'lg', variant: 'outline' }), 'bg-card')}>{t('next.trail')}</Link>}
    </section>
  )
}

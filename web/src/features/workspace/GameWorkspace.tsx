import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { useEffect, useEffectEvent, useRef, useMemo, useState, useCallback } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { useGame } from '@/hooks/queries/useGames'
import { useStages } from '@/hooks/queries/useStages'
import { anyRouteEnforced } from '@/features/build/baseRoutes'
import { PlaceBaseCard } from '@/features/build/PlaceBaseCard'
import { useBases } from '@/hooks/queries/useBases'
import { useTeams } from '@/hooks/queries/useTeams'
import { useTeamLocations } from '@/hooks/queries/useTeamLocations'
import { useProgress } from '@/hooks/queries/useMonitoring'
import { useAuthStore } from '@/lib/auth/store'
import { useIsDark } from '@/hooks/useIsDark'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { useWorkspaceStore } from '@/stores/workspace'
import { Marker, type MapMouseEvent, type MapRef } from 'react-map-gl/maplibre'
import { ChevronRight, Shapes } from 'lucide-react'
import { BasePin } from '@/components/map/BasePin'
import { buildPadding, showOnMap, type Point } from './mapView'
import { GameMap } from '@/components/map/GameMap'
import { getResolvedStyleUrl } from '@/lib/tile-sources'
import { BaseMarkers } from '@/components/map/BaseMarkers'
import { summarizeBases } from '@/components/map/baseSummary'
import type { AnchoredBox } from '@/components/map/mapLayout'
import { MapActionMenu } from '@/components/map/MapActionMenu'
import { TeamMarkers } from '@/components/map/TeamMarkers'
import { TopBar } from './TopBar'
import { Spinner } from '@/components/feedback/Spinner'
import { ContentDrawer } from '@/features/build/ContentDrawer'
import ReadinessIndicator from '@/features/build/ReadinessIndicator'
import GameSettingsPanel from '@/features/build/GameSettingsPanel'
import { CommandOverlay } from '@/features/command/CommandOverlay'
import { COLUMN_WIDTH, livePadding } from '@/features/command/sidePanel'
import ReviewOverlay from '@/features/review/ReviewOverlay'
import ResultsOverlay from '@/features/results/ResultsOverlay'
import { GlassPanel } from '@/components/layout/GlassPanel'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { useCreateBase } from '@/hooks/mutations/useBaseMutations'
import { recordOrganizedGame } from '@/features/dashboard/organizingRecency'
import {
  applyWorkspaceSnapshot,
  loadWorkspaceSnapshot,
  saveWorkspaceSnapshot,
  workspacePersistenceEnabled,
} from '@/stores/workspacePersistence'

interface PendingMapAction {
  position: { x: number; y: number }
  location: { lat: number; lng: number }
}

export function GameWorkspace() {
  const { t } = useTranslation()
  const { id: gameId } = useParams<{ id: string }>()
  const accountId = useAuthStore(s => s.user?.id)
  const dark = useIsDark()
  const phone = useIsMobile()

  // --- Data queries ---
  const {
    data: game,
    isLoading: gameLoading,
    isFetching: gameFetching,
    isFetchedAfterMount: gameFetched,
    error: gameError,
  } = useGame(gameId)
  const { data: stagesData } = useStages(gameId)
  const stages = useMemo(() => stagesData ?? [], [stagesData])
  const { data: bases = [], isLoading: basesLoading, isSuccess: basesLoaded } = useBases(gameId)
  const hasBases = bases.length > 0
  const { data: teams = [] } = useTeams(gameId)
  const [placing, setPlacing] = useState(false)
  // A place found by location or a pasted link, shown on the map until it is confirmed.
  const [spot, setSpot] = useState<Point | null>(null)
  const createBase = useCreateBase(gameId ?? '')
  const creatingBase = useRef(false)
  const [pendingMapAction, setPendingMapAction] =
    useState<PendingMapAction | null>(null)

  // --- Map ref for programmatic control ---
  const mapRefInstance = useRef<MapRef | null>(null)

  // --- Workspace store ---
  const mode = useWorkspaceStore((s) => s.mode)
  const selectedBaseId = useWorkspaceStore((s) => s.selectedBaseId)
  const selectedStageId = useWorkspaceStore((s) => s.selectedStageId)
  const drawerOpen = useWorkspaceStore((s) => s.drawerOpen)
  const openDrawer = useWorkspaceStore((s) => s.openDrawer)
  const selectBase = useWorkspaceStore((s) => s.selectBase)
  const inspectTeam = useWorkspaceStore((s) => s.inspectTeam)
  const inspectedBaseId = useWorkspaceStore((s) => s.inspectedBaseId)
  const inspectBase = useWorkspaceStore((s) => s.inspectBase)
  const saveMapView = useWorkspaceStore((s) => s.saveMapView)
  const preInspectMapView = useWorkspaceStore((s) => s.preInspectMapView)
  const teamLocationsVisible = useWorkspaceStore((s) => s.teamLocationsVisible)
  const impersonatedTeamId = useWorkspaceStore((s) => s.impersonatedTeamId)
  const settingsPanelOpen = useWorkspaceStore((s) => s.settingsPanelOpen)
  const setSettingsPanelOpen = useWorkspaceStore((s) => s.setSettingsPanelOpen)
  const setReadinessExpanded = useWorkspaceStore((s) => s.setReadinessExpanded)
  const reset = useWorkspaceStore((s) => s.reset)
  const closeMapActionMenu = useCallback(() => setPendingMapAction(null), [])

  // Fetch team locations only in command mode (perf optimization)
  const { data: locations = [] } = useTeamLocations(
    mode === 'command' ? gameId : undefined,
  )

  const { data: progressData } = useProgress(mode === 'command' ? gameId : undefined)
  const progress = useMemo(() => progressData ?? [], [progressData])
  const baseSummary = useMemo(() => summarizeBases(progress), [progress])
  const closedStageIds = useMemo(() => new Set(stages.filter((s) => !s.isActive).map((s) => s.id)), [stages])
  const [teamFlags, setTeamFlags] = useState<AnchoredBox[]>([])

  // Build base→status map for the impersonated team
  const impersonationMap = useMemo(() => {
    if (!impersonatedTeamId) return undefined
    const map = new Map<string, import('@/types').BaseStatus>()
    for (const p of progress) {
      if (p.teamId === impersonatedTeamId) {
        map.set(p.baseId, p.status)
      }
    }
    return map
  }, [impersonatedTeamId, progress])

  // Restore only after the game has passed its access check. A user action
  // while storage is loading wins over the older saved workspace.
  const authorizedGameId = game?.id
  const organizedOrgId = game?.orgId ?? null
  useEffect(() => {
    if (!accountId || !authorizedGameId || gameLoading || gameFetching || !gameFetched || gameError) return
    // Recency is a convenience; unavailable local storage cannot block editing.
    void recordOrganizedGame(accountId, authorizedGameId, organizedOrgId).catch(() => {})
  }, [accountId, authorizedGameId, organizedOrgId, gameLoading, gameFetching, gameFetched, gameError])

  // A game opens where the work is: the live view while it runs, the results once it has ended.
  // Leaving it clears the workspace. This runs before the restore below, so a saved place wins.
  const openGame = useEffectEvent(() => {
    const { modeChosen, drawerOpen, settingsPanelOpen, setMode } = useWorkspaceStore.getState()
    if (modeChosen || drawerOpen || settingsPanelOpen) return
    if (game?.status === 'live') setMode('command')
    if (game?.status === 'ended') setMode('results')
  })
  useEffect(() => {
    if (!authorizedGameId) return
    openGame()
    return reset
  }, [authorizedGameId, reset])

  useEffect(() => {
    if (!authorizedGameId || !accountId || !workspacePersistenceEnabled()) return
    let active = true
    let ready = false
    let changed = false
    const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
      // The checklist opens by itself and is not saved, so it never counts as the organizer's work.
      if (!active || state.readinessExpanded !== previous.readinessExpanded) return
      if (!ready) changed = true
      else saveWorkspaceSnapshot(accountId, authorizedGameId, state)
    })
    void loadWorkspaceSnapshot(accountId, authorizedGameId).then((snapshot) => {
      if (!active) return
      if (!changed && snapshot) applyWorkspaceSnapshot(snapshot)
      ready = true
      if (changed) saveWorkspaceSnapshot(accountId, authorizedGameId, useWorkspaceStore.getState())
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [accountId, authorizedGameId])


  // There is room for the whole checklist beside the map; a phone, and a game without its
  // first base, start with the summary.
  useEffect(() => {
    if (!phone && useWorkspaceStore.getState().readinessExpanded !== hasBases) setReadinessExpanded(hasBases)
  }, [phone, hasBases, setReadinessExpanded])

  // Building keeps the chosen base in the part of the map the panel leaves free, also
  // when the panel changes size. Moving the map by hand afterwards stays the organizer's choice.
  const chosen = mode === 'build' && drawerOpen ? bases.find((b) => b.id === selectedBaseId) : undefined
  const chosenId = chosen?.id
  const chosenLat = chosen?.lat
  const chosenLng = chosen?.lng
  useEffect(() => {
    const map = mapRefInstance.current
    const panel = document.querySelector('[data-testid="slide-drawer"]')
    if (!chosenId || !map || !panel || chosenLat == null || chosenLng == null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => showOnMap(map, { lat: chosenLat, lng: chosenLng }))
    observer.observe(panel)
    return () => observer.disconnect()
  }, [chosenId, chosenLat, chosenLng])

  // Restore map view when base inspector closes
  useEffect(() => {
    if (!inspectedBaseId && preInspectMapView && mapRefInstance.current) {
      mapRefInstance.current.flyTo({
        center: preInspectMapView.center,
        zoom: preInspectMapView.zoom,
        duration: 600,
      })
    }
  }, [inspectedBaseId, preInspectMapView])

  // --- Loading / error states ---
  if (gameLoading || basesLoading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-background">
        <Spinner />
      </div>
    )
  }

  if (gameError || !game) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-background">
        <p className="text-destructive" data-testid="workspace-error">
          {gameError?.message ?? t('build.gameNotFound')}
        </p>
      </div>
    )
  }

  // --- Handlers ---
  // Any enforced route (the game's or a stage's) freezes base structure once live.
  const canPlace = game.status === 'setup' || (game.status === 'live' && !anyRouteEnforced(game, stagesData))
  const first = basesLoaded && !hasBases
  const showPlaceCard = mode === 'build' && canPlace && (first || placing) && !drawerOpen && !createBase.isPending

  const handleBaseClick = (baseId: string) => {
    if (mode === 'build') {
      setSettingsPanelOpen(false)
      selectBase(baseId)
    } else if (mode === 'command') {
      const map = mapRefInstance.current
      if (map && !inspectedBaseId) {
        const center = map.getCenter()
        saveMapView([center.lng, center.lat], map.getZoom())
      }
      inspectBase(baseId)
      const base = bases.find((b) => b.id === baseId)
      if (base && map) {
        map.flyTo({
          center: [base.lng, base.lat],
          // Keep the base in the part of the map its panel leaves free.
          offset: phone ? [0, -map.getContainer().clientHeight * 0.26] : [-160, 0],
          zoom: Math.max(map.getZoom(), 15),
          duration: 600,
        })
      }
    }
  }

  function stopPlacing() {
    setPlacing(false)
    setSpot(null)
  }

  function findSpot(place: Point) {
    setSpot(place)
    if (mapRefInstance.current) showOnMap(mapRefInstance.current, place, 16)
  }

  async function placeBase(location: { lat: number; lng: number }) {
    if (creatingBase.current) return
    creatingBase.current = true
    try {
      const created = await createBase.mutateAsync({
        name: t('build.editor.newBase'),
        description: '',
        // The map highlights the selected stage, so a base placed there belongs to it.
        stageId: stagesData?.some((s) => s.id === selectedStageId) ? selectedStageId : null,
        ...location,
      })
      stopPlacing()
      selectBase(created.id)
    } catch {
      /* The mutation error stays visible on the map. */
    } finally {
      creatingBase.current = false
    }
  }

  const handleMapClick = (event: MapMouseEvent) => {
    if (mode === 'build' && canPlace) {
      const location = { lat: event.lngLat.lat, lng: event.lngLat.lng }
      if (spot) setSpot(location)
      else if (placing) void placeBase(location)
      else setPendingMapAction({ position: { x: event.point.x, y: event.point.y }, location })
      return
    }
    if (mode === 'command' && inspectedBaseId) {
      inspectBase(null)
    }
  }

  const handlePlaceBase = () => {
    if (!pendingMapAction) return
    const { lat, lng } = pendingMapAction.location
    setPendingMapAction(null)
    void placeBase({ lat, lng })
  }

  const handleTeamClick = (teamId: string) => {
    if (mode === 'command') {
      inspectTeam(teamId)
    }
  }

  return (
    <div className="h-full w-full relative overflow-hidden">
      {(createBase.isPending || createBase.isError) && (
        <OverlayPanel
          className="absolute left-3 right-3 top-[var(--workspace-top)] z-30 md:left-auto"
          padding="sm"
        >
          <p role={createBase.isError ? 'alert' : 'status'} className="text-sm">
            {t(
              createBase.isError
                ? 'build.editor.createBaseError'
                : 'build.compose.saving',
            )}
          </p>
        </OverlayPanel>
      )}
      <GameMap
        key={gameId}
        persistenceKey={accountId && gameId ? `operator:${accountId}:${gameId}` : undefined}
        className="workspace-map h-full w-full"
        mapStyle={getResolvedStyleUrl(game.tileSource, dark)}
        initialCenter={
          bases.length > 0 ? [bases[0].lng, bases[0].lat] : undefined
        }
        initialZoom={bases.length > 0 ? 15 : 3}
        fitPoints={
          bases.length > 0
            ? bases.map((b) => [b.lng, b.lat] as [number, number])
            : undefined
        }
        fitPadding={mode === 'build' ? buildPadding(phone) : livePadding(phone)}
        onMapRef={(ref) => {
          mapRefInstance.current = ref
        }}
        onClick={handleMapClick}
      >
        <BaseMarkers
          bases={bases}
          mode={mode}
          selectedBaseId={mode === 'command' ? inspectedBaseId : selectedBaseId}
          selectedStageId={selectedStageId}
          onBaseClick={handleBaseClick}
          impersonation={impersonationMap}
          summary={baseSummary}
          teamCount={teams.length}
          closedStageIds={closedStageIds}
          avoid={teamFlags}
        />
        {mode === 'command' && teamLocationsVisible && (
          <TeamMarkers
            locations={locations}
            teams={teams}
            onTeamClick={handleTeamClick}
            bases={bases}
            coveredRight={mode === 'command' && !phone ? COLUMN_WIDTH : 0}
            onLayout={setTeamFlags}
          />
        )}
        {showPlaceCard && spot && (
          <Marker longitude={spot.lng} latitude={spot.lat} anchor="bottom">
            <BasePin state="ready" selected label={t('build.place.newSpot')} />
          </Marker>
        )}
      </GameMap>

      {pendingMapAction && (
        <MapActionMenu
          position={pendingMapAction.position}
          onPlaceBase={handlePlaceBase}
          onClose={closeMapActionMenu}
        />
      )}

      {/* TopBar floating above the map */}
      <div className="workspace-controls">
        <TopBar game={game} stages={stages} />

        {/* Mode overlays */}
        <AnimatePresence>
          {mode === 'build' && (
            <motion.div
              key="build"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <ContentDrawer
                gameId={gameId!}
                onCreateBase={() => setPlacing(true)}
                footer={!phone && game.status === 'setup' && (
                  <ReadinessIndicator gameId={gameId!} gameStatus={game.status} compact />
                )}
              />
              {/* What to do next: on a phone above and below the map, otherwise in one column beside it. */}
              {(phone || !drawerOpen) && !settingsPanelOpen && (
                <div className="pointer-events-none absolute inset-x-2 bottom-18 top-[var(--workspace-top)] z-20 flex flex-col justify-between gap-3 md:inset-x-auto md:bottom-0 md:left-0 md:w-[21.5rem] md:justify-start md:overflow-y-auto md:px-3 md:pb-4 lg:w-[23.5rem]">
                  {showPlaceCard ? (
                    <GlassPanel data-map-cover className="pointer-events-auto shrink-0 bg-card shadow-overlay">
                      <PlaceBaseCard
                        first={first}
                        spot={spot}
                        onFound={findSpot}
                        onNearby={(place) => {
                          const map = mapRefInstance.current
                          if (first && map && map.getZoom() < 5) showOnMap(map, place, 14)
                        }}
                        onPlace={() => spot && void placeBase(spot)}
                        onCancel={placing || spot ? stopPlacing : undefined}
                      />
                    </GlassPanel>
                  ) : phone && <span />}
                  <GlassPanel data-map-cover className="pointer-events-auto flex max-h-[60%] shrink-0 flex-col overflow-hidden bg-card shadow-overlay max-md:mr-12 md:max-h-none">
                    {game.status === 'setup' && (
                      <div className="min-h-0 overflow-y-auto border-b border-border">
                        <ReadinessIndicator gameId={gameId!} gameStatus={game.status} />
                      </div>
                    )}
                    {!drawerOpen && (
                      <button
                        type="button"
                        onClick={() => openDrawer()}
                        data-testid="open-content-panel"
                        className="flex min-h-13 w-full shrink-0 cursor-pointer items-center gap-2.5 px-4 text-left text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                      >
                        <Shapes size={18} className="shrink-0 text-primary" aria-hidden />
                        <span className="min-w-0 flex-1">{t('build.openContent')}</span>
                        <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />
                      </button>
                    )}
                  </GlassPanel>
                </div>
              )}
            </motion.div>
          )}
          {mode === 'command' && (
            <motion.div
              key="command"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <CommandOverlay gameId={gameId!} />
            </motion.div>
          )}
          {mode === 'review' && (
            <motion.div
              key="review"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <ReviewOverlay gameId={gameId!} />
            </motion.div>
          )}
          {mode === 'results' && (
            <motion.div
              key="results"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            >
              <ResultsOverlay gameId={gameId!} />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Settings panel -- accessible in any mode */}
        {settingsPanelOpen && <GameSettingsPanel gameId={gameId!} />}
      </div>
    </div>
  )
}

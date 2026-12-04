import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { type CheckInResponse, type GameDataResponse, type SubmissionResponse } from '@pointfinder/api'
import { baseRoute, capturedRouteVisit, isPreparing, overlayReceipts, type CheckInProof, type PendingAction, type PendingCheckIn, type SyncOutcome } from '@pointfinder/game-core'
import { useAuth, useServices } from '@/app/player/services'
import { useGameResource } from '@/app/player/gameResource'
import { buildLogbook, newlyUnlocked, type Logbook } from '@/features/player/logbook'
import { isDocumentsChange } from '@/features/player/usePlayerDocuments'

/** Realtime events that change what the player sees. Everything else is operator-only. */
const SNAPSHOT_EVENTS = new Set(['activity', 'game_status', 'stage_unlock', 'submission_status', 'quiz_state_changed'])
const DATA_EVENTS = new Set(['game_config', 'stage_unlock', 'game_status'])
const NO_PENDING: PendingAction[] = []

export type ActionResult =
  | { state: 'synced'; response?: unknown }
  | { state: 'queued' }
  | { state: 'failed'; error: string; code?: string | null; details?: Record<string, string> }
  | { state: 'auth' }

function fromOutcome(o: SyncOutcome | undefined): ActionResult {
  if (!o) return { state: 'queued' }
  switch (o.result) {
    case 'synced': return { state: 'synced', response: o.response }
    case 'retry_later': return { state: 'queued' }
    case 'failed': return { state: 'failed', error: o.error, code: o.code, details: o.details }
    case 'auth_required': return { state: 'auth' }
  }
}

/**
 * Everything the player screens need for one game: cached game data, the canonical
 * snapshot, the local queue merged in, realtime invalidation, and the two actions.
 * Network failures fall back to the last cached copy so the app keeps working in the woods.
 */
export function usePlayerGame() {
  const auth = useAuth()
  const { client, queue, media } = useServices()
  const qc = useQueryClient()
  const gameId = auth.kind === 'player' ? auth.gameId : null
  const teamId = auth.kind === 'player' ? auth.teamId : null
  const playerId = auth.kind === 'player' ? auth.playerId : null
  const observation = useMemo(() => queue.observe(playerId ? gameId : null), [queue, gameId, playerId])
  const [needsAuth, setNeedsAuth] = useState(false)
  const [previous, setPrevious] = useState<Logbook | null>(null)
  const [unlocked, setUnlocked] = useState<string[]>([])

  const data = useGameResource('gameData', gameId, playerId, () => client.api.player.gameData(gameId!), () => 0)
  const raw = useGameResource('snapshot', gameId, playerId, () => queue.readSnapshot(gameId!, playerId!, () => client.api.player.snapshot(gameId!)), value => value.stateVersion, () => !queue.hasPendingCoverage(gameId!, playerId!))

  const invalidate = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['snapshot', gameId] })
    void qc.invalidateQueries({ queryKey: ['gameData', gameId] })
    void qc.invalidateQueries({ queryKey: ['playerQuiz', gameId] })
  }, [qc, gameId])

  const sync = useCallback(async () => {
    if (navigator.onLine === false) return { ran: false, outcomes: [], authRequired: false }
    const report = await queue.sync()
    if (report.authRequired) setNeedsAuth(true)
    if (report.outcomes.some((o) => o.result === 'synced' || (o.result === 'failed' && o.code?.startsWith('QUIZ_')))) invalidate()
    return report
  }, [queue, invalidate])

  const subscribe = useCallback((notify: () => void) => {
    const offQueue = observation.subscribe(notify)
    if (!gameId) return offQueue
    const initial = window.setTimeout(() => void sync(), 0)
    const online = () => void sync()
    window.addEventListener('online', online)
    client.realtime.connect(gameId)
    const offEvent = client.realtime.onEvent((e) => {
      if (SNAPSHOT_EVENTS.has(e.type)) void qc.invalidateQueries({ queryKey: ['snapshot', gameId] })
      if (DATA_EVENTS.has(e.type)) void qc.invalidateQueries({ queryKey: ['gameData', gameId] })
      if (e.type === 'quiz_state_changed') void qc.invalidateQueries({ queryKey: ['playerQuiz', gameId] })
      if (e.type === 'notification') void qc.invalidateQueries({ queryKey: ['notifications'] })
      if (isDocumentsChange(e)) void qc.invalidateQueries({ queryKey: ['documents', gameId] })
    })
    const offReconnect = client.realtime.onReconnect(() => { invalidate(); void sync() })
    return () => { window.clearTimeout(initial); window.removeEventListener('online', online); offQueue(); offEvent(); offReconnect(); client.realtime.disconnect() }
  }, [observation, client, qc, gameId, invalidate, sync])
  const queueView = useSyncExternalStore(subscribe, observation.getSnapshot)
  const pending = queueView?.pending ?? NO_PENDING
  const snapshot = useMemo(() => raw.data && queueView && !queueView.error ? overlayReceipts(raw.data, queueView.receipts) : undefined, [raw.data, queueView])

  const logbook = useMemo(
    () => (snapshot && data.data ? buildLogbook(snapshot.progress, data.data.bases, pending.filter(row => !isPreparing(row))) : null),
    [snapshot, data.data, pending],
  )

  // The "you unlocked something" moment: bases that turned from locked to open.
  if (logbook !== previous) {
    const fresh = logbook ? newlyUnlocked(previous, logbook) : []
    setPrevious(logbook)
    if (fresh.length) setUnlocked(fresh)
  }

  const route = useMemo(() => baseRoute(snapshot?.game ?? data.data, snapshot?.progress ?? data.data?.progress ?? [], pending), [snapshot, data.data, pending])

  const checkIn = useCallback(async (baseId: string, proof: CheckInProof, intake?: PendingCheckIn): Promise<ActionResult> => {
    if (!gameId) return { state: 'auth' }
    const action = intake ?? await queue.enqueueCheckIn({ id: crypto.randomUUID(), gameId, baseId, proof }, true)
    if (isPreparing(action) || action.lastErrorCode === 'ROUTE_INTAKE_INTERRUPTED') {
      let decision = capturedRouteVisit(snapshot?.game ?? data.data, snapshot?.progress ?? data.data?.progress ?? [], action)
      if (decision.missing !== null && onlineManager.isOnline() && navigator.onLine !== false) {
        const updated = await queue.duringPreparation(action, () => raw.refetch())
        if (updated.isSuccess && updated.data) {
          const view = await queue.view(gameId)
          const current = overlayReceipts(updated.data, view.receipts)
          decision = capturedRouteVisit(current.game, current.progress, action)
        }
      }
      const missing = decision.missing
      if (missing !== null) {
        await queue.discard(action.id)
        return missing === undefined
          ? { state: 'failed', error: 'Connect to refresh the base order before checking in.', code: 'ROUTE_STATE_UNAVAILABLE' }
          : { state: 'failed', error: `Visit Base ${missing} first`, code: 'PREVIOUS_BASE_REQUIRED', details: { nextRequiredBaseNumber: String(missing) } }
      }
      if (!await queue.releaseRouteIntake(action.id, decision.prerequisiteCheckInIds, proof)) {
        const saved = await queue.savedVisit(gameId, baseId, action.id)
        if (saved?.state === 'acknowledged') return { state: 'synced' }
        if (!saved || saved.state === 'discarded') return { state: 'failed', error: '', code: 'ROUTE_INTAKE_INTERRUPTED' }
        if (saved.state === 'failed' && !isPreparing(saved)) return { state: 'failed', error: saved.lastError ?? '', code: saved.lastErrorCode, details: saved.lastErrorDetails }
        return { state: 'queued' }
      }
    }
    const report = await sync()
    const remaining = (await queue.list()).find((a) => a.id === action.id)
    const r = remaining?.state === 'failed'
      ? { state: 'failed' as const, error: remaining.lastError ?? '', code: remaining.lastErrorCode, details: remaining.lastErrorDetails }
      : fromOutcome(report.outcomes.find((o) => o.id === action.id))
    return r.state === 'synced' ? { state: 'synced', response: r.response as CheckInResponse | undefined } : r
  }, [gameId, queue, sync, raw, snapshot, data.data])

  /** A text, check-in-only or choice answer; a choice answer carries the chosen option ids. */
  const submit = useCallback(async (baseId: string, challengeId: string, answer: string, selectedOptionIds?: string[]): Promise<ActionResult> => {
    if (!gameId) return { state: 'auth' }
    const action = await queue.enqueueSubmission({ id: crypto.randomUUID(), gameId, baseId, challengeId, answer, selectedOptionIds: selectedOptionIds?.length ? selectedOptionIds : null, fileUrls: null })
    const report = await sync()
    const r = fromOutcome(report.outcomes.find((o) => o.id === action.id))
    return r.state === 'synced' ? { state: 'synced', response: r.response as SubmissionResponse | undefined } : r
  }, [gameId, queue, sync])

  /** Photo/video answers: files are copied into app-owned storage before the action is queued. */
  const submitMedia = useCallback(async (baseId: string, challengeId: string, answer: string, files: File[], draftId?: string): Promise<ActionResult> => {
    if (!gameId) return { state: 'auth' }
    const action = await media.enqueueSubmission({ id: draftId ?? crypto.randomUUID(), gameId, baseId, challengeId, answer, files })
    const report = await sync()
    const r = fromOutcome(report.outcomes.find((o) => o.id === action.id))
    return r.state === 'synced' ? { state: 'synced', response: r.response as SubmissionResponse | undefined } : r
  }, [gameId, media, sync])

  return {
    gameId,
    playerId,
    teamId,
    data: data.data as GameDataResponse | undefined,
    snapshot,
    logbook,
    route,
    pending,
    receipts: queueView?.receipts ?? [],
    isLoading: data.isLoading || raw.isLoading || (!!gameId && !queueView),
    error: (data.error ?? raw.error ?? queueView?.error ?? null) as Error | null,
    fromCache: data.fromCache || raw.fromCache,
    refreshingCachedRoute: raw.refreshingCache,
    needsAuth,
    unlocked,
    clearUnlocked: () => setUnlocked([]),
    refetch: invalidate,
    sync,
    checkIn,
    submit,
    submitMedia,
    retry: (id?: string) => (id ? queue.retry(id) : queue.retryPending(gameId!)).then(() => sync()),
    discard: (id: string) => queue.discard(id),
  }
}

export type PlayerGame = ReturnType<typeof usePlayerGame>

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, type CheckInResponse, type GameDataResponse, type PlayerSnapshotResponse, type SubmissionResponse } from '@pointfinder/api'
import { baseRoute, missingPreviousBase, overlayReceipts, type CheckInProof, type PendingAction, type SyncOutcome } from '@pointfinder/game-core'
import { useAuth, useServices } from '@/app/player/services'
import { gameCache } from '@/platform'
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
  const [fromCache, setFromCache] = useState(false)
  const playerId = auth.kind === 'player' ? auth.playerId : null
  const observation = useMemo(() => queue.observe(playerId ? gameId : null), [queue, gameId, playerId])
  const queueView = useSyncExternalStore(observation.subscribe, observation.getSnapshot)
  const pending = queueView?.pending ?? NO_PENDING
  const [needsAuth, setNeedsAuth] = useState(false)
  const previous = useRef<Logbook | null>(null)
  const [unlocked, setUnlocked] = useState<string[]>([])

  const cached = useCallback(
    async <T,>(key: string, fetcher: () => Promise<T>, version: (v: T) => number, maySave = () => true): Promise<T> => {
      try {
        const value = await fetcher()
        const stateVersion = version(value)
        const newest = async () => {
          const hit = await gameCache.load<T>(key).catch(() => null)
          return hit && hit.stateVersion > stateVersion ? hit.snapshot : value
        }
        const winner = maySave() ? await gameCache.save(key, stateVersion, value).catch(newest) : await newest()
        setFromCache(false)
        return winner
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) {
          const hit = await gameCache.load<T>(key).catch(() => null)
          if (hit) {
            setFromCache(true)
            return hit.snapshot
          }
        }
        throw err
      }
    },
    [],
  )

  const data = useQuery({
    queryKey: ['gameData', gameId],
    queryFn: () => cached(`data:${auth.kind === 'player' ? auth.playerId : ''}:${gameId}`, () => client.api.player.gameData(gameId!), () => 0),
    enabled: gameId !== null,
    staleTime: 60_000,
    networkMode: 'always',
  })
  const snapshot = useQuery({
    queryKey: ['snapshot', gameId],
    queryFn: () => cached(`snapshot:${playerId}:${gameId}`, () => queue.readSnapshot(gameId!, playerId!, () => client.api.player.snapshot(gameId!)), value => value.stateVersion, () => !queue.hasPendingCoverage(gameId!, playerId!)),
    select: useCallback((value: PlayerSnapshotResponse) => queueView && !queueView.error ? overlayReceipts(value, queueView.receipts) : undefined, [queueView]),
    enabled: gameId !== null,
    staleTime: 15_000,
    networkMode: 'always',
    retry: false,
  })

  const invalidate = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['snapshot', gameId] })
    void qc.invalidateQueries({ queryKey: ['gameData', gameId] })
    void qc.invalidateQueries({ queryKey: ['playerQuiz', gameId] })
  }, [qc, gameId])

  // Sync: on mount, when the network returns, and every half minute while something is pending.
  const sync = useCallback(async () => {
    if (navigator.onLine === false) return { ran: false, outcomes: [], authRequired: false }
    const report = await queue.sync()
    if (report.authRequired) setNeedsAuth(true)
    if (report.outcomes.some((o) => o.result === 'synced' || (o.result === 'failed' && o.code?.startsWith('QUIZ_')))) invalidate()
    return report
  }, [queue, invalidate])

  useEffect(() => {
    const initialSync = window.setTimeout(() => void sync(), 0)
    const online = () => void sync()
    window.addEventListener('online', online)
    const timer = window.setInterval(() => { if (pending.length) void sync() }, 30_000)
    return () => { window.clearTimeout(initialSync); window.removeEventListener('online', online); window.clearInterval(timer) }
  }, [sync, pending.length])

  // Realtime is invalidation; the snapshot is canonical.
  useEffect(() => {
    if (!gameId) return
    client.realtime.connect(gameId)
    const offEvent = client.realtime.onEvent((e) => {
      if (SNAPSHOT_EVENTS.has(e.type)) void qc.invalidateQueries({ queryKey: ['snapshot', gameId] })
      if (DATA_EVENTS.has(e.type)) void qc.invalidateQueries({ queryKey: ['gameData', gameId] })
      if (e.type === 'quiz_state_changed') void qc.invalidateQueries({ queryKey: ['playerQuiz', gameId] })
      if (e.type === 'notification') void qc.invalidateQueries({ queryKey: ['notifications'] })
      if (isDocumentsChange(e)) void qc.invalidateQueries({ queryKey: ['documents', gameId] })
    })
    const offReconnect = client.realtime.onReconnect(() => { invalidate(); void sync() })
    return () => { offEvent(); offReconnect(); client.realtime.disconnect() }
  }, [client, qc, gameId, invalidate, sync])

  const logbook = useMemo(
    () => (snapshot.data && data.data ? buildLogbook(snapshot.data.progress, data.data.bases, pending) : null),
    [snapshot.data, data.data, pending],
  )

  // The "you unlocked something" moment: bases that turned from locked to open.
  useEffect(() => {
    if (!logbook) return
    const fresh = newlyUnlocked(previous.current, logbook)
    previous.current = logbook
    if (fresh.length) setUnlocked(fresh)
  }, [logbook])

  const route = useMemo(() => baseRoute(snapshot.data?.game ?? data.data, snapshot.data?.progress ?? data.data?.progress ?? [], pending), [snapshot.data, data.data, pending])

  const checkIn = useCallback(async (baseId: string, proof: CheckInProof): Promise<ActionResult> => {
    if (!gameId) return { state: 'auth' }
    // Refresh team-wide progress before deciding: another teammate may have visited the prerequisite.
    const currentSnapshot = route.enabled && navigator.onLine !== false ? (await snapshot.refetch()).data ?? snapshot.data : snapshot.data
    const actions = (await queue.list()).filter((a) => a.gameId === gameId)
    const currentRoute = baseRoute(currentSnapshot?.game ?? data.data, currentSnapshot?.progress ?? data.data?.progress ?? [], actions)
    const missing = missingPreviousBase(currentRoute, currentSnapshot?.progress.find((p) => p.baseId === baseId))
    if (missing !== null) return missing === undefined
      ? { state: 'failed', error: 'Connect to refresh the base order before checking in.', code: 'ROUTE_STATE_UNAVAILABLE' }
      : { state: 'failed', error: `Visit Base ${missing} first`, code: 'PREVIOUS_BASE_REQUIRED', details: { nextRequiredBaseNumber: String(missing) } }
    const base = currentSnapshot?.progress.find((p) => p.baseId === baseId)
    const prerequisiteCheckInIds = base?.checkedInAt ? [] : currentRoute.provisionalCheckInIds.filter((id) => {
      const proof = actions.find((a) => a.id === id)
      const prior = currentSnapshot?.progress.find((p) => p.baseId === proof?.baseId)
      return typeof prior?.sequenceNumber === 'number' && typeof base?.sequenceNumber === 'number' && prior.sequenceNumber < base.sequenceNumber
    })
    const action = await queue.enqueueCheckIn({ id: crypto.randomUUID(), gameId, baseId, proof, prerequisiteCheckInIds })
    const report = await sync()
    const remaining = (await queue.list()).find((a) => a.id === action.id)
    const r = remaining?.state === 'failed'
      ? { state: 'failed' as const, error: remaining.lastError ?? '', code: remaining.lastErrorCode, details: remaining.lastErrorDetails }
      : fromOutcome(report.outcomes.find((o) => o.id === action.id))
    return r.state === 'synced' ? { state: 'synced', response: r.response as CheckInResponse | undefined } : r
  }, [gameId, queue, sync, route.enabled, snapshot, data.data])

  /** A text, check-in-only or choice answer; a choice answer carries the chosen option ids. */
  const submit = useCallback(async (baseId: string, challengeId: string, answer: string, selectedOptionIds?: string[]): Promise<ActionResult> => {
    if (!gameId) return { state: 'auth' }
    const action = await queue.enqueueSubmission({ id: crypto.randomUUID(), gameId, baseId, challengeId, answer, selectedOptionIds: selectedOptionIds?.length ? selectedOptionIds : null, fileUrls: null })
    const report = await sync()
    const r = fromOutcome(report.outcomes.find((o) => o.id === action.id))
    return r.state === 'synced' ? { state: 'synced', response: r.response as SubmissionResponse | undefined } : r
  }, [gameId, queue, sync])

  /** Photo/video answers: files are copied into app-owned storage before the action is queued. */
  const submitMedia = useCallback(async (baseId: string, challengeId: string, answer: string, files: File[]): Promise<ActionResult> => {
    if (!gameId) return { state: 'auth' }
    const action = await media.enqueueSubmission({ id: crypto.randomUUID(), gameId, baseId, challengeId, answer, files })
    const report = await sync()
    const r = fromOutcome(report.outcomes.find((o) => o.id === action.id))
    return r.state === 'synced' ? { state: 'synced', response: r.response as SubmissionResponse | undefined } : r
  }, [gameId, media, sync])

  return {
    gameId,
    playerId,
    teamId,
    data: data.data as GameDataResponse | undefined,
    snapshot: snapshot.data,
    logbook,
    route,
    pending,
    receipts: queueView?.receipts ?? [],
    isLoading: data.isLoading || snapshot.isLoading || (!!gameId && !queueView),
    error: (data.error ?? snapshot.error ?? queueView?.error ?? null) as Error | null,
    fromCache,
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

import type { ApiError, CheckInResponse, EntityId, PlayerSnapshotResponse, QuizFinalize, QuizReceipt, SubmissionResponse } from '@pointfinder/api'
import type { CheckInProof } from './proof'
import { eligibleVisits } from './baseOrder'
import { quizPayloadHash, receiptFor, type ObservedSnapshot, type QueueReceipt } from './receipts'

/**
 * Offline action queue for the player.
 *
 * A check-in or a submission made without connectivity is stored here and
 * replayed later, check-ins first, oldest first. Nothing is ever dropped
 * silently: an action the server refuses is marked `failed` with its reason
 * and stays visible until a person decides. The action id doubles as the
 * submission idempotency key, so a replay after a timeout is not a duplicate.
 */

export type PendingActionType = 'check_in' | 'submission'
export type PendingActionState = 'pending' | 'in_flight' | 'failed'

export interface PendingActionBase {
  /** Owner of persisted work. Optional only for migration of pre-consolidation records. */
  playerId?: EntityId
  /** UUID. Also the idempotency key for submissions. */
  id: string
  gameId: EntityId
  baseId: EntityId
  createdAt: string
  sequence?: number
  revision?: string
  lease?: { token: string; until: number }
  preparingUntil?: number
  attempts: number
  /** Earliest time the next attempt may run, epoch ms. */
  nextAttemptAt: number
  state: PendingActionState
  lastError?: string | null
  lastErrorCode?: string | null
  lastErrorStatus?: number
  lastErrorDetails?: Record<string, string>
}

export interface PendingCheckIn extends PendingActionBase {
  type: 'check_in'
  /** The whole proof, so a queued arrival replays exactly the fix that was taken. */
  proof: CheckInProof
  /** Pending earlier route check-ins that must sync before this proof. */
  prerequisiteCheckInIds?: string[]
  earlierVisits?: { id: string; baseId: string }[]
}

export interface LegacySubmission extends PendingActionBase {
  type: 'submission'
  submissionKind?: undefined
  challengeId: EntityId
  answer: string
  /** Chosen option ids on a choice challenge; the server grades them when the action replays. */
  selectedOptionIds?: string[] | null
  fileUrls?: string[] | null
  media?: PendingMedia[]
}

export interface PendingQuiz extends PendingActionBase {
  type: 'submission'
  submissionKind: 'base_quiz'
  playerId: EntityId
  teamId: EntityId
  challengeId: EntityId
  quizAttempt: Omit<QuizFinalize, 'idempotencyKey' | 'challengeId'>
}

export type PendingSubmission = LegacySubmission | PendingQuiz
export type QuizInput = Pick<PendingQuiz, 'id' | 'gameId' | 'baseId' | 'challengeId' | 'playerId' | 'teamId' | 'quizAttempt'>

export class QuizFinalConflict extends Error {}

/** The bytes live in app-owned storage; only recoverable metadata goes in the queue. */
export interface PendingMedia {
  id: string
  name: string
  contentType: string
  size: number
  uploadedBytes: number
  sessionId?: string
  fileUrl?: string
}

export type PendingAction = PendingCheckIn | PendingSubmission

export function isPreparing(row: PendingAction) {
  return row.lastErrorCode === 'ROUTE_VALIDATING' || row.lastErrorCode === 'MEDIA_STAGING'
}

function preparationState(row: PendingAction, now: number): PendingAction {
  if (!isPreparing(row) || (row.preparingUntil ?? 0) > now) return row
  return { ...row, preparingUntil: undefined, lastErrorCode: row.type === 'check_in' ? 'ROUTE_INTAKE_INTERRUPTED' : 'MEDIA_RESELECT_REQUIRED' }
}

type DiscardedVisit = Pick<PendingCheckIn, 'id' | 'playerId' | 'gameId' | 'baseId' | 'revision'> & { type: 'check_in'; state: 'discarded' }
export type QueueRecord = PendingAction | QueueReceipt | DiscardedVisit

function isPending(row: QueueRecord): row is PendingAction {
  return row.state !== 'acknowledged' && row.state !== 'discarded'
}

export abstract class QueueStore {
  abstract records(gameId?: string): Promise<QueueRecord[]>
  abstract insert(action: PendingAction): Promise<void>
  abstract replace(expected: QueueRecord, next: QueueRecord | null): Promise<boolean>
  onExternalChange?(listener: () => void): () => void
  async list(): Promise<PendingAction[]> {
    return (await this.records()).filter(isPending)
  }
}

export interface QueueExecutor {
  checkIn(action: PendingCheckIn): Promise<CheckInResponse>
  submit(action: LegacySubmission): Promise<SubmissionResponse>
  finalizeQuiz?(action: PendingQuiz): Promise<QuizReceipt>
}

export type SyncOutcome =
  | { id: string; result: 'synced'; response?: unknown }
  | { id: string; result: 'retry_later'; inMs: number; error: string }
  | { id: string; result: 'failed'; error: string; code?: string | null; details?: Record<string, string> }
  | { id: string; result: 'auth_required' }

export interface SyncReport {
  ran: boolean
  outcomes: SyncOutcome[]
  /** True when a 401 stopped the run; the session must be fixed before syncing again. */
  authRequired: boolean
}

export interface OfflineQueueOptions {
  store: QueueStore
  executor: QueueExecutor
  isOnline?: () => boolean
  now?: () => number
  /** Backoff cap for retryable failures. */
  maxBackoffMs?: number
  /** Error codes that mean the server already has this action. Treated as synced. */
  alreadyDoneCodes?: readonly string[]
  /** Best-effort cleanup after the action has been durably removed. */
  onRemoved?: (action: PendingAction) => Promise<void>
  owner?: () => string | null
  teamId?: () => string | null
}

const DEFAULT_ALREADY_DONE: readonly string[] = ['MANUAL_CHECKIN_ALREADY_CHECKED_IN']
const LEASE_MS = 120_000

export class OfflineQueue {
  private syncing: Promise<SyncReport> | null = null
  private activeLease?: { id: string; token: string }
  private readonly retryTimers = new Map<string, { wall: number; monotonic: number }>()
  private readonly pendingCoverage = new Map<string, { receipt: QueueReceipt; version: number }>()
  private coverageRetry?: ReturnType<typeof setTimeout>
  private readonly listeners = new Set<() => void>()
  private readonly now: () => number

  constructor(private readonly options: OfflineQueueOptions) {
    this.now = options.now ?? (() => Date.now())
  }

  /** Every read of the durable store goes through here, so old rows arrive in today's shape. */
  private async stored(): Promise<PendingAction[]> {
    return (await this.options.store.list()).map(row => preparationState(normalizeAction(row), this.now()))
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  async view(gameId: string) {
    const records = await this.options.store.records(gameId)
    return {
      pending: sortForSync(records.filter(isPending).map(row => preparationState(normalizeAction(row), this.now()))),
      receipts: records.filter((row): row is QueueReceipt => row.state === 'acknowledged').sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0)),
    }
  }

  observe(gameId: string | null) {
    let view: (Awaited<ReturnType<OfflineQueue['view']>> & { error?: Error }) | null = null
    return {
      getSnapshot: () => view,
      subscribe: (notify: () => void) => {
        let version = 0
        let expiry: ReturnType<typeof setTimeout> | undefined
        const refresh = async () => {
          const read = ++version
          const next = gameId ? await this.view(gameId).catch((cause: unknown) => ({ pending: [], receipts: [], error: cause instanceof Error ? cause : new Error('Offline storage unavailable') })) : { pending: [], receipts: [] }
          if (read === version) {
            clearTimeout(expiry)
            const deadline = Math.min(...next.pending.flatMap(row => isPreparing(row) && row.preparingUntil ? [row.preparingUntil] : []))
            if (Number.isFinite(deadline)) expiry = setTimeout(update, Math.max(0, deadline - this.now()))
            view = next; notify()
          }
        }
        const update = () => { void refresh() }
        const off = this.onChange(update)
        const offExternal = this.options.store.onExternalChange?.(update)
        update()
        return () => { version++; clearTimeout(expiry); off(); offExternal?.() }
      },
    }
  }

  hasPendingCoverage(gameId: string, owner: string) {
    return Array.from(this.pendingCoverage.values()).some(({ receipt }) => receipt.gameId === gameId && receipt.playerId === owner)
  }

  async readSnapshot(gameId: string, owner: string, fetchSnapshot: () => Promise<PlayerSnapshotResponse>): Promise<ObservedSnapshot> {
    const { receipts } = await this.view(gameId)
    const snapshot = await fetchSnapshot()
    if (snapshot.game.id !== gameId) return snapshot
    const captured = receipts.filter(row => row.type !== 'base_quiz' && row.playerId === owner && (row.type === 'check_in' || row.teamId === snapshot.team?.id) &&
      (row.coveredAtVersion === undefined || row.coveredAtVersion > snapshot.stateVersion))
    for (const receipt of captured) {
      const previous = this.pendingCoverage.get(receipt.id)
      if (!previous || previous.version > snapshot.stateVersion) this.pendingCoverage.set(receipt.id, { receipt, version: snapshot.stateVersion })
    }
    await this.flushCoverage()
    if (this.hasPendingCoverage(gameId, owner) && !this.coverageRetry) {
      this.coverageRetry = setTimeout(() => { this.coverageRetry = undefined; void this.flushCoverage() }, 1000)
    }
    return captured.length ? { ...snapshot, coveredReceiptIds: captured.map(row => row.id) } : snapshot
  }

  private async flushCoverage() {
    for (const entry of [...this.pendingCoverage.values()]) {
      const { receipt, version } = entry
      if (this.options.owner && receipt.playerId !== this.options.owner()) continue
      const persisted = await this.persistCoverage(receipt, version).catch(() => false)
      if (persisted && this.pendingCoverage.get(receipt.id) === entry) this.pendingCoverage.delete(receipt.id)
    }
  }

  private async persistCoverage(receipt: QueueReceipt, version: number) {
    let current: QueueReceipt | undefined = receipt
    while (current && (current.coveredAtVersion === undefined || current.coveredAtVersion > version)) {
      if (await this.options.store.replace(current, { ...current, coveredAtVersion: version })) { this.emit(); return true }
      const refreshed = (await this.view(receipt.gameId)).receipts.find(row => row.id === receipt.id && row.playerId === receipt.playerId)
      if ((this.options.owner && this.options.owner() !== receipt.playerId) || refreshed?.revision === current.revision) return false
      current = refreshed
    }
    return true
  }

  async list(): Promise<PendingAction[]> {
    return sortForSync(await this.stored())
  }

  async pendingCount(): Promise<number> {
    return (await this.stored()).filter((a) => a.state !== 'failed').length
  }

  async failedCount(): Promise<number> {
    return (await this.stored()).filter((a) => a.state === 'failed' && !isPreparing(a)).length
  }

  async savedVisit(gameId: string, baseId: string, id: string) {
    return (await this.options.store.records(gameId)).find(row => row.type === 'check_in' && row.id === id && row.baseId === baseId && row.playerId === this.options.owner?.())
  }

  async enqueueCheckIn(input: { id: string; gameId: EntityId; baseId: EntityId; proof: CheckInProof; prerequisiteCheckInIds?: string[] }, holdForRoute = false, capturedAt = this.now()): Promise<PendingCheckIn> {
    const owner = this.options.owner?.()
    const actions = await this.stored()
    const existing = actions.find(
      (a): a is PendingCheckIn => a.type === 'check_in' && a.gameId === input.gameId && a.baseId === input.baseId && (a.id === input.id || (!holdForRoute && a.state !== 'failed')),
    )
    this.requireSameOwner(owner)
    if (existing) return existing
    const earlierVisits = holdForRoute ? eligibleVisits(actions, true).filter(row => row.gameId === input.gameId && !(Date.parse(row.createdAt) > capturedAt)).map(({ id, baseId }) => ({ id, baseId })) : undefined
    const action: PendingCheckIn = { type: 'check_in', ...input, ...fresh(capturedAt), ...(holdForRoute ? { state: 'failed', lastErrorCode: 'ROUTE_VALIDATING', preparingUntil: this.now() + LEASE_MS, earlierVisits } as const : {}), ...(owner ? { playerId: owner } : {}) }
    await this.options.store.insert(action)
    // A fresh tag scan supersedes refused proofs at this base. Preserve their dependent
    // failures: those later scans happened before the prerequisite was accepted.
    for (const previous of actions) {
      if (previous.type !== 'check_in' || previous.gameId !== input.gameId || previous.baseId !== input.baseId || previous.state !== 'failed' || isPreparing(previous)) continue
      await this.discardAction(previous)
    }
    this.emit()
    return action
  }

  async releaseRouteIntake(id: string, prerequisiteCheckInIds: string[], proof: CheckInProof) {
    const action = (await this.stored()).find(row => row.id === id)
    if (action?.type !== 'check_in' || !['ROUTE_VALIDATING', 'ROUTE_INTAKE_INTERRUPTED'].includes(action.lastErrorCode ?? '') ||
      !await this.options.store.replace(action, { ...action, preparingUntil: undefined, earlierVisits: undefined, proof, prerequisiteCheckInIds, state: 'pending', lastErrorCode: null })) return false
    this.emit()
    return true
  }

  async enqueueSubmission(input: {
    id: string
    gameId: EntityId
    baseId: EntityId
    challengeId: EntityId
    answer: string
    selectedOptionIds?: string[] | null
    fileUrls?: string[] | null
    media?: PendingMedia[]
  }, stageMedia = false): Promise<LegacySubmission> {
    const owner = this.options.owner?.()
    const existing = (await this.stored()).find((a) => a.id === input.id)
    this.requireSameOwner(owner)
    if (existing?.type === 'check_in') throw new Error('Action ID already belongs to a check-in')
    if (existing?.submissionKind === 'base_quiz') throw new QuizFinalConflict('Action ID already belongs to a quiz final')
    if (existing && !(stageMedia && existing.lastErrorCode === 'MEDIA_RESELECT_REQUIRED')) return existing
    const action: LegacySubmission = { type: 'submission', ...input, ...fresh(this.now()), ...(stageMedia ? { state: 'failed', lastErrorCode: 'MEDIA_STAGING', preparingUntil: this.now() + LEASE_MS } as const : {}), ...(owner ? { playerId: owner } : {}) }
    if (existing) {
      if (!await this.options.store.replace(existing, action)) throw new Error('Media draft changed')
      await this.options.onRemoved?.(existing).catch(() => {})
    } else await this.options.store.insert(action)
    this.emit()
    return action
  }

  async enqueueQuiz(input: QuizInput): Promise<void> {
    const payloadHash = await quizPayloadHash(input)
    const existing = async () => {
      const row = (await this.options.store.records(input.gameId)).find(record => record.id === input.id)
      if (!row) return false
      const frozenHash = row.type === 'base_quiz' ? row.payloadHash :
        row.state !== 'acknowledged' && row.type === 'submission' && row.submissionKind === 'base_quiz' ? await quizPayloadHash(row) : undefined
      if (frozenHash !== payloadHash) throw new QuizFinalConflict('A different final was already saved on this device')
      return true
    }
    const frozen = await existing()
    this.requireSameOwner(input.playerId)
    if (this.options.teamId && this.options.teamId() !== input.teamId) throw Object.assign(new Error('Player team changed'), { status: 401 })
    if (frozen) return
    try { await this.options.store.insert({ ...input, type: 'submission', submissionKind: 'base_quiz', ...fresh(this.now()) }) }
    catch (error) { if (!await existing()) throw error }
    this.emit()
  }

  async finishMediaDraft(draft: LegacySubmission) {
    const row = (await this.stored()).find(action => action.id === draft.id)
    if (row?.type !== 'submission' || row.submissionKind || !['MEDIA_STAGING', 'MEDIA_RESELECT_REQUIRED'].includes(row.lastErrorCode ?? '') || row.media?.[0]?.id !== draft.media?.[0]?.id) throw new Error('Media draft changed')
    const ready = { ...row, preparingUntil: undefined, state: 'pending' as const, lastErrorCode: null }
    if (!await this.options.store.replace(row, ready)) throw new Error('Media draft changed')
    this.emit()
    return ready
  }

  async duringPreparation<T>(action: PendingCheckIn | LegacySubmission, prepare: () => Promise<T>) {
    const update = async (until: number) => {
      const row = (await this.options.store.list()).find(item => item.id === action.id && item.playerId === action.playerId)
      if (!row || !isPreparing(row) || row.type !== action.type || (row.type === 'submission' && (row.submissionKind || action.type !== 'submission' || row.media?.[0]?.id !== action.media?.[0]?.id))) return
      if (await this.options.store.replace(row, preparationState({ ...row, preparingUntil: until }, this.now()))) this.emit()
    }
    let writing = Promise.resolve()
    const heartbeat = setInterval(() => { writing = writing.then(() => update(this.now() + LEASE_MS)).catch(() => {}) }, LEASE_MS / 2)
    try { return await prepare() }
    catch (error) { clearInterval(heartbeat); await writing; await update(0); throw error }
    finally { clearInterval(heartbeat); await writing }
  }

  /** Put a failed action back in line, e.g. after the player fixed the cause. */
  async retry(id: string): Promise<void> {
    const a = (await this.stored()).find((x) => x.id === id)
    if (!a || liveLease(a, this.now()) || isPreparing(a) || requiresRescan(a) || a.lastErrorCode === 'MEDIA_RESELECT_REQUIRED' || (a.type === 'submission' && a.submissionKind === 'base_quiz' && a.state === 'failed')) return
    await this.options.store.replace(a, { ...a, lease: undefined, state: 'pending', attempts: 0, nextAttemptAt: 0, lastError: null, lastErrorCode: null })
    this.emit()
  }

  async retryPending(gameId: string): Promise<void> {
    if (this.syncing) await this.syncing
    const actions = (await this.stored()).filter(action => action.gameId === gameId)
    for (const action of actions) {
      if (action.state === 'pending' && action.nextAttemptAt && !queueDependencies(action, actions).length) {
        if (await this.options.store.replace(action, { ...action, nextAttemptAt: 0 })) this.retryTimers.delete(action.id)
      }
    }
    this.emit()
  }

  async discard(id: string): Promise<void> {
    const action = (await this.stored()).find((a) => a.id === id)
    if (action) await this.discardAction(action)
  }

  private async discardAction(action: PendingAction): Promise<void> {
    if (liveLease(action, this.now())) throw new Error('Cannot discard an action while it is syncing')
    // A discarded prerequisite did not reach the server; its later proofs must be rescanned.
    const { id, playerId, gameId, baseId } = action
    if (await this.options.store.replace(action, action.type === 'check_in' ? { id, gameId, baseId, playerId, type: 'check_in', state: 'discarded' } : null)) {
      if (action.type === 'check_in') await this.failRouteDependents(id)
      await this.options.onRemoved?.(action).catch(() => {})
    }
    this.emit()
  }

  /** Upload progress is persisted before notifying subscribers. */
  async updateMedia(id: string, media: PendingMedia[]): Promise<void> {
    const action = (await this.stored()).find((a) => a.id === id)
    const lease = this.activeLease
    if (!action || action.type !== 'submission' || action.submissionKind || !lease || lease.id !== id || action.lease?.token !== lease.token ||
      !await this.options.store.replace(action, { ...action, media, lease: { token: lease.token, until: this.now() + LEASE_MS } })) throw new Error('Submission claim is no longer available')
    this.emit()
  }

  /**
   * Replay everything that is due. Concurrent calls share one run.
   * Stops at the first 401 so a dead session does not burn the backoff of
   * every queued action.
   */
  sync(): Promise<SyncReport> {
    if (this.syncing) return this.syncing
    this.syncing = this.run().finally(() => {
      this.syncing = null
    })
    return this.syncing
  }

  private async run(): Promise<SyncReport> {
    await this.flushCoverage()
    const outcomes: SyncOutcome[] = []
    const actions = sortForSync(await this.stored())
    for (const action of actions) {
      if (action.state === 'failed') continue
      if (action.type === 'submission' || action.prerequisiteCheckInIds?.length) {
        const records = action.type === 'submission' ? await this.stored() : await this.options.store.records(action.gameId)
        const discarded = action.type === 'check_in' && records.find(row => row.state === 'discarded' && action.prerequisiteCheckInIds?.includes(row.id))
        if (discarded) {
          await this.failRouteDependents(discarded.id)
          continue
        }
        const dependencies = queueDependencies(action, records.filter(isPending))
        const refused = dependencies.find(row => row.state === 'failed' && !isPreparing(preparationState(row, this.now())))
        if (action.type === 'check_in' && refused) await this.failRouteDependents(refused.id)
        if (dependencies.length) continue
      }
      const now = this.now()
      if (liveLease(action, now)) continue
      if (!this.retryDue(action, now)) continue
      if (this.options.isOnline?.() === false) break
      const token = crypto.randomUUID()
      const claimed = { ...action, state: 'in_flight' as const, lease: { token, until: now + LEASE_MS } }
      const teamId = this.options.teamId?.()
      if (!await this.options.store.replace(action, claimed)) continue
      this.retryTimers.delete(action.id)
      this.activeLease = { id: action.id, token }
      this.emit()
      let response: CheckInResponse | SubmissionResponse | QuizReceipt | undefined
      let receipt: QueueReceipt | undefined
      let cls: Classification | undefined
      try {
        if (action.type === 'check_in') response = await this.options.executor.checkIn(action)
        else if (action.submissionKind === 'base_quiz') {
          this.requireSameOwner(action.playerId)
          if (this.options.teamId && teamId !== action.teamId) throw Object.assign(new Error('Player team changed'), { status: 401 })
          response = await this.options.executor.finalizeQuiz?.(action)
        }
        else response = await this.options.executor.submit(action)
      } catch (e) {
        cls = classify(e, action.type === 'check_in' ? this.options.alreadyDoneCodes ?? DEFAULT_ALREADY_DONE : [])
      } finally {
        this.activeLease = undefined
      }
      const current = (await this.stored()).find(row => row.id === action.id && row.lease?.token === token)
      if (!current) continue
      if (!cls) {
        try {
          const verified = receiptFor(current, response, teamId)
          if (verified.type === 'base_quiz' && current.type === 'submission' && current.submissionKind === 'base_quiz') verified.payloadHash = await quizPayloadHash(current)
          receipt = verified
        } catch (error) { cls = classify(error, []) }
      }
      if (cls?.kind === 'already_done') {
        const { id, gameId, baseId, playerId, createdAt, sequence } = action
        receipt = { type: 'check_in', state: 'acknowledged', id, gameId, baseId, playerId, createdAt, sequence, checkedInAt: createdAt }
      }
      if (receipt) {
        if (!await this.options.store.replace(current, receipt)) continue
        await this.options.onRemoved?.(current).catch(() => {})
        outcomes.push({ id: action.id, result: 'synced', response })
        this.emit()
        continue
      }
      if (!cls || cls.kind === 'already_done') continue
      if (cls.kind === 'auth') {
        if (!await this.options.store.replace(current, { ...current, lease: undefined, state: 'pending' })) continue
        outcomes.push({ id: action.id, result: 'auth_required' })
        this.emit()
        return { ran: true, outcomes, authRequired: true }
      }
      const attempts = action.attempts + 1
      if (cls.kind === 'retry') {
        const inMs = backoffMs(attempts, this.options.maxBackoffMs)
        const nextAttemptAt = this.now() + inMs
        if (!await this.options.store.replace(current, {
          ...current,
          lease: undefined,
          state: 'pending',
          attempts,
          nextAttemptAt,
          lastError: cls.message,
          lastErrorCode: cls.code ?? null,
          lastErrorDetails: cls.details,
        })) continue
        this.retryTimers.set(action.id, { wall: nextAttemptAt, monotonic: performance.now() + inMs })
        outcomes.push({ id: action.id, result: 'retry_later', inMs, error: cls.message })
      } else {
        if (!await this.options.store.replace(current, {
          ...current,
          lease: undefined,
          state: 'failed',
          attempts,
          lastError: cls.message,
          lastErrorCode: cls.code ?? null,
          lastErrorStatus: cls.status,
          lastErrorDetails: cls.details,
        })) continue
        outcomes.push({ id: action.id, result: 'failed', error: cls.message, code: cls.code ?? null, details: cls.details })
        await this.failRouteDependents(action.id)
      }
      this.emit()
    }
    return { ran: true, outcomes, authRequired: false }
  }

  private async failRouteDependents(id: string): Promise<void> {
    const actions = await this.stored()
    for (const a of actions) {
      if (a.type !== 'check_in' || a.state === 'failed' || !a.prerequisiteCheckInIds?.includes(id)) continue
      if (await this.options.store.replace(a, { ...a, lease: undefined, state: 'failed', lastErrorCode: 'PREVIOUS_CHECK_IN_FAILED', lastError: 'A previous check-in could not sync. Scan this tag again after resolving it.' })) await this.failRouteDependents(a.id)
    }
    this.emit()
  }

  private emit() {
    for (const l of this.listeners) l()
  }

  private retryDue(action: PendingAction, now: number) {
    const remaining = action.nextAttemptAt - now
    if (!(remaining > 0 && remaining <= (this.options.maxBackoffMs ?? 60_000))) return true
    let timer = this.retryTimers.get(action.id)
    if (timer?.wall !== action.nextAttemptAt) {
      timer = { wall: action.nextAttemptAt, monotonic: performance.now() + remaining }
      this.retryTimers.set(action.id, timer)
    }
    return performance.now() >= timer.monotonic
  }

  private requireSameOwner(owner: string | null | undefined) {
    if (this.options.owner && (!owner || owner !== this.options.owner())) {
      throw Object.assign(new Error('Player session changed while queuing an action'), { status: 401, code: 'UNAUTHENTICATED' })
    }
  }
}

function fresh(nowMs: number) {
  return { createdAt: new Date(nowMs).toISOString(), attempts: 0, nextAttemptAt: 0, state: 'pending' as const, lastError: null, lastErrorCode: null }
}

export function queueDependencies(action: PendingAction, rows: PendingAction[]): PendingAction[] {
  return rows.filter(row => row.type === 'check_in' && row.gameId === action.gameId && (action.type === 'submission'
    ? row.baseId === action.baseId : action.prerequisiteCheckInIds?.includes(row.id)))
}

function liveLease(action: PendingAction, now: number): boolean {
  const remaining = (action.lease?.until ?? 0) - now
  return action.state === 'in_flight' && !!action.lease && remaining > 0 && remaining <= LEASE_MS
}

/** Check-ins before submissions, then oldest first. A submission depends on its base's check-in. */
export function sortForSync(actions: PendingAction[]): PendingAction[] {
  const ordered = [...actions].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'check_in' ? -1 : 1
    if (a.sequence !== undefined || b.sequence !== undefined) return (a.sequence ?? 0) - (b.sequence ?? 0)
    return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  })
  const byId = new Map(ordered.map(action => [action.id, action]))
  const seen = new Set<string>()
  const result: PendingAction[] = []
  function visit(action: PendingAction) {
    if (seen.has(action.id)) return
    seen.add(action.id)
    if (action.type === 'check_in') for (const id of action.prerequisiteCheckInIds ?? []) {
      const prerequisite = byId.get(id)
      if (prerequisite?.type === 'check_in') visit(prerequisite)
    }
    result.push(action)
  }
  ordered.forEach(visit)
  return result
}

/** 2s, 4s, 8s ... capped. */
export function backoffMs(attempts: number, capMs = 60_000): number {
  return Math.min(capMs, 2000 * 2 ** Math.min(Math.max(attempts, 1) - 1, 10))
}

type Classification =
  | { kind: 'retry'; message: string; code?: string; details?: Record<string, string> }
  | { kind: 'fail'; message: string; status?: number; code?: string; details?: Record<string, string> }
  | { kind: 'already_done' }
  | { kind: 'auth' }

function classify(error: unknown, alreadyDone: readonly string[]): Classification {
  const e = error as Partial<ApiError> & { message?: string }
  const code = typeof e?.code === 'string' ? e.code : undefined
  const status = typeof e?.status === 'number' ? e.status : undefined
  const message = typeof e?.message === 'string' && e.message ? e.message : 'Unknown error'
  if (code && alreadyDone.includes(code)) return { kind: 'already_done' }
  if (status === 401 || code === 'UNAUTHENTICATED') return { kind: 'auth' }
  if (e?.retryable === true) return { kind: 'retry', message, code }
  if (status === undefined) return { kind: 'retry', message, code }
  return { kind: 'fail', message, status, code, details: e.fieldErrors }
}

/** In-memory store for tests and desktop development. */
export class MemoryQueueStore extends QueueStore {
  private items = new Map<string, QueueRecord>()
  private sequence = 0
  async records(gameId?: string) { return structuredClone([...this.items.values()].filter(row => !gameId || row.gameId === gameId)) }
  async insert(action: PendingAction) {
    if (this.items.has(action.id)) throw new Error('Action already exists')
    this.items.set(action.id, structuredClone({ ...action, sequence: ++this.sequence, revision: crypto.randomUUID() }))
  }
  async replace(expected: QueueRecord, next: QueueRecord | null) {
    const current = this.items.get(expected.id)
    if (!current || current.revision !== expected.revision || current.playerId !== expected.playerId) return false
    if (next) this.items.set(expected.id, structuredClone({ ...next, revision: crypto.randomUUID() }))
    else this.items.delete(expected.id)
    return true
  }
}

/** A refused route proof may only be replaced by a fresh scan at the base. */
export function requiresRescan(action: PendingAction): boolean {
  return action.type === 'check_in' && ['PREVIOUS_BASE_REQUIRED', 'PREVIOUS_CHECK_IN_FAILED', 'ROUTE_INTAKE_INTERRUPTED'].includes(action.lastErrorCode ?? '')
}

/**
 * Rows written before proofs were typed carry `nfcToken` and no `proof`.
 * They were all tag taps, so that is what they become. Reading is enough:
 * the row is rewritten in today's shape the next time anything touches it.
 */
export function normalizeAction(action: PendingAction): PendingAction {
  if (action.type !== 'check_in') return action
  const legacy = action as PendingCheckIn & { nfcToken?: unknown }
  if (legacy.proof || typeof legacy.nfcToken !== 'string') return action
  const { nfcToken, ...rest } = legacy
  return { ...rest, proof: { type: 'nfc', token: nfcToken } }
}

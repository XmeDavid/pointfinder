import { createClient, type PointFinderClient } from '@pointfinder/api'
import { OfflineQueue, toCheckInRequest, uploadSubmissionMedia, type QueueRecord, type QueueStore, type PendingAction } from '@pointfinder/game-core'
import { createPlatformServices } from '@/platform'
import { apiOrigin } from '@/platform/config'
import type { PlatformServices } from '@/platform/contracts'
import { createMediaService, type PlayerMediaService } from './media'
import { createAccountServices, type AccountServices } from './account'
import { secrets } from '@/platform'
import { GuestResumeStore } from '@/platform/guestResume'
import { quizDraftKey } from './quizStorage'

export interface AppServices { client: PointFinderClient; queue: OfflineQueue; media: PlayerMediaService; account: AccountServices; guestResume: GuestResumeStore; cache: PlatformServices['cache'] }
type OwnedAction = PendingAction & { playerId?: string }

/** Each session sees and replays only its own durable actions. */
export function playerQueueStore(store: QueueStore, playerId: () => string | null, teamId?: () => string | null): QueueStore {
  const visible = (row: QueueRecord) => !!row.playerId && row.playerId === playerId() &&
    (!teamId || !('teamId' in row) || row.teamId === teamId())
  const readOwned = async <Row extends QueueRecord>(read: () => Promise<Row[]>): Promise<Row[]> => {
    const owner = playerId(), team = teamId?.()
    if (!owner) return []
    const rows = await read()
    return owner === playerId() && team === teamId?.() ? rows.filter(visible) : []
  }
  return {
    list: () => readOwned(() => store.list()),
    records: gameId => readOwned(() => store.records(gameId)),
    async insert(action) {
      const owner = playerId()
      if (!owner || (action.playerId && action.playerId !== owner)) throw new Error('A matching player session is required to queue actions')
      await store.insert({ ...action, playerId: owner })
    },
    replace: async (expected, next) => visible(expected) && (!next || next.playerId === expected.playerId) && store.replace(expected, next),
    onExternalChange: store.onExternalChange?.bind(store),
  }
}
export async function createServices(platform?: PlatformServices): Promise<AppServices> {
  const p = platform ?? await createPlatformServices()
  const guestResume = new GuestResumeStore(p.secrets ?? secrets, p.fetch, apiOrigin())
  const client: PointFinderClient = createClient({ baseUrl: apiOrigin(), fetch: guestResume.observe(() => client.session.current), tokenStore: p.tokens, socketFactory: p.socketFactory })
  await client.session.restore()
  // The account session is restored right after the player one, before any runtime starts.
  const account = createAccountServices({ baseUrl: apiOrigin(), fetch: p.fetch, secrets: p.secrets ?? secrets })
  await account.session.restore()
  if (p.media.prune) {
    const allActions = await p.queue.list()
    const retained = allActions.flatMap((action) => action.type === 'submission' && !action.submissionKind ? (action.media ?? []).map((item) => item.id) : [])
    await p.media.prune(retained).catch(() => {})
  }
  const playerId = () => client.session.current.kind === 'player' ? client.session.current.playerId : null
  const teamId = () => client.session.current.kind === 'player' ? client.session.current.teamId : null
  // Legacy queues had no owner. Attribute them only during restoration of the
  // existing player, before any new account can join on this installation.
  if (playerId()) {
    for (const action of await p.queue.list() as OwnedAction[]) {
      if (!action.playerId && action.gameId === (client.session.current.kind === 'player' ? client.session.current.gameId : null)) {
        await p.queue.replace(action, { ...action, playerId: playerId()! } as OwnedAction)
      }
    }
  }
  const restored = client.session.current
  if (restored.kind === 'player') {
    for (const row of await p.queue.records(restored.gameId)) {
      if (row.type !== 'base_quiz' || row.playerId !== restored.playerId || row.teamId !== restored.teamId) continue
      const key = quizDraftKey({ ...row, playerId: restored.playerId }, { ...row.quizReceipt, expectedSlotVersion: row.quizReceipt.slotVersionUsed })
      await p.cache.clear(key, row.id).catch(() => {})
    }
    for (const kind of ['data', 'snapshot']) {
      const oldKey = `${kind}:${restored.gameId}`
      const key = `${kind}:${restored.playerId}:${restored.gameId}`
      const legacy = await p.cache.load(oldKey)
      if (legacy) {
        if (!await p.cache.load(key)) await p.cache.save(key, legacy.stateVersion, legacy.snapshot)
        await p.cache.clear(oldKey)
      }
    }
  }
  function requireOwner(action: PendingAction) {
    if (!playerId() || (action as OwnedAction).playerId !== playerId()) throw Object.assign(new Error('Player session changed'), { status: 401 })
  }
  const queue = new OfflineQueue({
    owner: playerId,
    isOnline: () => navigator.onLine !== false,
    teamId,
    store: playerQueueStore(p.queue, playerId, teamId),
    executor: {
      checkIn: (a) => { requireOwner(a); return client.api.player.checkIn(a.gameId, a.baseId, toCheckInRequest(a.proof)) },
      finalizeQuiz: async (action) => {
        requireOwner(action)
        const controller = new AbortController()
        const off = client.session.subscribe(auth => {
          if (auth.kind !== 'player' || auth.playerId !== action.playerId || auth.gameId !== action.gameId || auth.teamId !== action.teamId) controller.abort()
        })
        try { return await client.api.quizzes.finalize(action.gameId, action.baseId, { ...action.quizAttempt, idempotencyKey: action.id, challengeId: action.challengeId }, controller.signal) }
        finally { off() }
      },
      submit: async (a) => {
        requireOwner(a)
        const original = client.session.current
        const requireSession = () => {
          requireOwner(a)
          if (client.session.current.kind !== 'player' || original.kind !== 'player' || client.session.current.token !== original.token) throw Object.assign(new Error('Player session changed'), { status: 401 })
        }
        const fileUrls = await uploadSubmissionMedia(a, { store: p.media, api: client.api.player.uploads, requireSession, checkpoint: (id, media) => queue.updateMedia(id, media) })
        requireSession()
        return client.api.player.submit(a.gameId, { baseId: a.baseId, challengeId: a.challengeId, answer: a.answer, selectedOptionIds: a.selectedOptionIds?.length ? a.selectedOptionIds : undefined, fileUrls: fileUrls.length ? fileUrls : undefined, idempotencyKey: a.id })
      },
    },
    onRemoved: async (action) => {
      if (action.type !== 'submission') return
      if (action.submissionKind === 'base_quiz') await p.cache.clear(quizDraftKey(action, action.quizAttempt), action.id)
      else await Promise.allSettled((action.media ?? []).map((item) => p.media.remove(item.id)))
    },
  })
  return { client, queue, media: createMediaService(p.media, queue, () => client.session.current), account, guestResume, cache: p.cache }
}
let services: Promise<AppServices> | undefined
export function getServices(): Promise<AppServices> {
  services ??= createServices().catch((error) => { services = undefined; throw error })
  return services
}

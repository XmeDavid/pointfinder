import type { AuthState } from '@pointfinder/api'
import type { TagPayload } from '@pointfinder/game-core'
import { kv } from '@/platform'

type Player = Extract<AuthState, { kind: 'player' }>
type Owner = Pick<Player, 'playerId' | 'teamId' | 'gameId'>
type Intent = { tag: TagPayload; intentId: string; capturedAt: number; owner: string | null }
type TagState = { tagJoinId: string; tagOwner?: string }

const prefix = 'pf.tag-join.'
const lifetime = 30 * 60_000

export function tagState(state: unknown): TagState | null {
  return state && typeof state === 'object' && 'tagJoinId' in state && typeof state.tagJoinId === 'string' ? state as TagState : null
}

export function tagOwner({ playerId, teamId, gameId }: Owner): string {
  return JSON.stringify([playerId, teamId, gameId])
}

export function tagDestination(tag: TagPayload): string {
  return `/base/${encodeURIComponent(tag.baseId)}?token=${encodeURIComponent(tag.token ?? '')}`
}

const timestamp = (time: number) => String(time).padStart(16, '0')

export async function startTagJoin(tag: TagPayload): Promise<TagState> {
  const now = Date.now()
  const intentId = crypto.randomUUID()
  const tagJoinId = `${timestamp(now + lifetime)}:${intentId}`
  await kv.removeRange(prefix, prefix + timestamp(now + 1))
  await kv.set(prefix + tagJoinId, JSON.stringify({ tag, intentId, capturedAt: now, owner: null } satisfies Intent))
  return { tagJoinId }
}

export async function joinIntent(state: TagState | null): Promise<Intent | null> {
  if (!state || !(Number(state.tagJoinId.split(':', 1)[0]) > Date.now())) return null
  const raw = await kv.get(prefix + state.tagJoinId)
  return raw ? JSON.parse(raw) as Intent : null
}

export async function bindTagJoin(state: TagState | null, owner: Owner): Promise<boolean> {
  const intent = await joinIntent(state)
  if (!state || !intent) return false
  const identity = tagOwner(owner)
  if (intent.owner !== null) return intent.owner === identity
  return kv.compareExchange(prefix + state.tagJoinId, JSON.stringify(intent), JSON.stringify({ ...intent, owner: identity }))
}

export async function acknowledgeTagJoin(state: TagState | null, owner: Owner, path: string, visitId: string | null): Promise<void> {
  if (!state || state.tagOwner !== tagOwner(owner)) return
  const intent = await joinIntent(state)
  if (intent && intent.intentId === visitId && intent.owner === state.tagOwner && tagDestination(intent.tag) === path) await kv.compareExchange(prefix + state.tagJoinId, JSON.stringify(intent), null)
}

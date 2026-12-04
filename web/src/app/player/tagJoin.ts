import type { AuthState } from '@pointfinder/api'
import type { TagPayload } from '@pointfinder/game-core'

type Player = Extract<AuthState, { kind: 'player' }>
type Owner = Pick<Player, 'playerId' | 'teamId' | 'gameId'>
type Intent = { tag: TagPayload; owner: string | null; expiresAt: number }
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

function readIntent(key: string): Intent | null {
  const raw = sessionStorage.getItem(key)
  if (!raw) return null
  try {
    const intent: Intent = JSON.parse(raw)
    if (intent.expiresAt > Date.now() && typeof intent.tag?.baseId === 'string') return intent
  } catch { return null }
  return null
}

export function startTagJoin(tag: TagPayload): TagState {
  const tagJoinId = crypto.randomUUID()
  for (let index = sessionStorage.length - 1; index >= 0; index--) {
    const key = sessionStorage.key(index)
    if (key?.startsWith(prefix) && !readIntent(key)) sessionStorage.removeItem(key)
  }
  sessionStorage.setItem(prefix + tagJoinId, JSON.stringify({ tag, owner: null, expiresAt: Date.now() + lifetime } satisfies Intent))
  return { tagJoinId }
}

export function joinIntent(state: TagState | null): Intent | null {
  return state ? readIntent(prefix + state.tagJoinId) : null
}

export function bindTagJoin(state: TagState | null, owner: Owner): boolean {
  const intent = joinIntent(state)
  if (!state || !intent) return false
  const identity = tagOwner(owner)
  if (intent.owner !== null) return intent.owner === identity
  sessionStorage.setItem(prefix + state.tagJoinId, JSON.stringify({ ...intent, owner: identity }))
  return true
}

export function acknowledgeTagJoin(state: TagState | null, owner: Owner, path: string): void {
  if (!state || state.tagOwner !== tagOwner(owner)) return
  const intent = joinIntent(state)
  if (intent && intent.owner === state.tagOwner && tagDestination(intent.tag) === path) sessionStorage.removeItem(prefix + state.tagJoinId)
}

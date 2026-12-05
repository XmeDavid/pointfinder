import type { AuthState } from '@pointfinder/api'
import type { TagPayload } from '@pointfinder/game-core'

type Player = Extract<AuthState, { kind: 'player' }>
type TagState = { tagJoinId: string; tagOwner?: string }
let fresh: { id: string; tag: TagPayload | null; capturedAt: number } | null = null

export function tagState(state: unknown): TagState | null {
  return state && typeof state === 'object' && 'tagJoinId' in state && typeof state.tagJoinId === 'string' ? state as TagState : null
}

export function tagOwner({ playerId, teamId, gameId }: Pick<Player, 'playerId' | 'teamId' | 'gameId'>): string {
  return JSON.stringify([playerId, teamId, gameId])
}

export function startTagJoin(tag: TagPayload): TagState {
  fresh = { id: crypto.randomUUID(), tag, capturedAt: Date.now() }
  return { tagJoinId: fresh.id }
}

export function takeFreshTag(state: TagState | null) {
  if (!fresh?.tag || fresh.id !== state?.tagJoinId) return null
  const scan = { ...fresh, tag: fresh.tag }
  fresh.tag = null
  return isLiveTagJoin(state) ? scan : null
}

export function isLiveTagJoin(state: TagState | null) {
  return !!fresh && fresh.id === state?.tagJoinId && Date.now() - fresh.capturedAt < 30 * 60_000
}

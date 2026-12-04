import type { OfflineQueue, PendingCheckIn } from '@pointfinder/game-core'

let intakeSession: string | undefined

export async function captureTag(queue: OfflineQueue, gameId: string, baseId: string, token: string) {
  const id = crypto.randomUUID()
  const action = await queue.enqueueCheckIn({ id, gameId, baseId, proof: { type: 'nfc', token } }, true)
  return { session: intakeSession ??= crypto.randomUUID(), tagVisit: action.id === id ? id : null, playerId: action.playerId, gameId, baseId }
}

export function tagNavigation(state: unknown): state is Awaited<ReturnType<typeof captureTag>> {
  return !!state && typeof state === 'object' && 'session' in state && typeof state.session === 'string' && 'tagVisit' in state
}

export function capturedTag(state: unknown, pending: readonly (PendingCheckIn | { type: 'submission' })[], baseId: string) {
  return tagNavigation(state) && state.session === intakeSession ? pending.find((row): row is PendingCheckIn => row.type === 'check_in' && row.baseId === baseId && row.id === state.tagVisit && row.lastErrorCode === 'ROUTE_INTAKE_INTERRUPTED') : undefined
}

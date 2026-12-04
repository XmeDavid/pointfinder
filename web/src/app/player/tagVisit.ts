import type { OfflineQueue, PendingCheckIn } from '@pointfinder/game-core'

export async function captureTag(queue: OfflineQueue, gameId: string, baseId: string, token: string, intent?: { intentId?: string; capturedAt?: number }) {
  const id = intent?.intentId ?? crypto.randomUUID()
  const action = await queue.enqueueCheckIn({ id, gameId, baseId, proof: { type: 'nfc', token } }, true, intent?.capturedAt).catch(async error => {
    const saved = intent?.intentId && await queue.savedVisit(gameId, baseId, id)
    if (!saved) throw error
    return saved
  })
  return { tagVisit: action.id === id ? id : null, playerId: action.playerId, gameId, baseId }
}

export function tagNavigation(state: unknown): state is Awaited<ReturnType<typeof captureTag>> & { savedTagValue?: string } {
  return !!state && typeof state === 'object' && 'gameId' in state && 'playerId' in state && 'tagVisit' in state
}

export function capturedTag(state: unknown, pending: readonly (PendingCheckIn | { type: 'submission' })[], baseId: string) {
  return tagNavigation(state) && state.baseId === baseId ? pending.find((row): row is PendingCheckIn => row.type === 'check_in' && row.baseId === baseId && row.playerId === state.playerId && row.gameId === state.gameId && row.id === state.tagVisit && (row.lastErrorCode === 'ROUTE_VALIDATING' || row.lastErrorCode === 'ROUTE_INTAKE_INTERRUPTED')) : undefined
}

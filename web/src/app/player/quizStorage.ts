import { ApiError, type QuizPlayerView, type QuizRef } from '@pointfinder/api'
import type { QuizInput } from '@pointfinder/game-core'
import type { GameCache } from '@/platform/contracts'

export type QuizScope = Pick<QuizInput, 'playerId' | 'teamId' | 'gameId' | 'baseId'>
export interface QuizDraft { id: string; position: number; picks: Record<string, string[]> }

function prefix(scope: QuizScope, revision: string) {
  return ['quiz', scope.playerId, scope.teamId, scope.gameId, scope.baseId, revision].map(encodeURIComponent).join(':')
}

export function quizDraftKey(scope: QuizScope, slot: Pick<QuizInput['quizAttempt'], 'revisionId' | 'runId' | 'expectedSlotVersion'>) {
  return `${prefix(scope, slot.revisionId)}:${encodeURIComponent(slot.runId)}:draft:${slot.expectedSlotVersion}`
}

export async function openQuizDraft(cache: GameCache, key: string): Promise<QuizDraft> {
  const existing = await cache.load<QuizDraft>(key)
  const id = await cache.save(`${key}:identity`, 0, existing?.snapshot.id ?? crypto.randomUUID(), 'create')
  return cache.save<QuizDraft>(key, 0, { id, position: 0, picks: {} }, 'create')
}

export function quizProjectionKey(scope: QuizScope, revisionId: string, runId: string) {
  return `${prefix(scope, revisionId)}:${encodeURIComponent(runId)}`
}

export async function readPlayerQuiz(cache: GameCache, scope: QuizScope, ref: QuizRef, fetchView: () => Promise<QuizPlayerView>, visit?: string | null, reportCache?: (state: 'offline' | 'write_failed') => void) {
  const key = prefix(scope, ref.revisionId)
  const index = visit ? `${key}:visit:${encodeURIComponent(visit)}` : null
  let view: QuizPlayerView
  try {
    view = await fetchView()
    if (view.baseId !== scope.baseId || view.quizId !== ref.quizId || view.revisionId !== ref.revisionId) {
      throw new ApiError({ status: 409, code: 'QUIZ_REVISION_STALE', message: 'Quiz changed' })
    }
  } catch (error) {
    if (index && error instanceof ApiError && error.status === 0) {
      const run = await cache.load<string>(index)
      const hit = run && await cache.load<QuizPlayerView>(quizProjectionKey(scope, ref.revisionId, run.snapshot))
      if (hit && hit.snapshot.quizId === ref.quizId) { reportCache?.('offline'); return hit.snapshot }
    } else if (index && error instanceof ApiError && [401, 403, 404, 409].includes(error.status)) {
      await cache.clear(index).catch(() => {})
    }
    throw error
  }
  try {
    const saved = await cache.save(quizProjectionKey(scope, ref.revisionId, view.runId), view.team.slotVersion, view)
    if (index) await cache.save(index, 0, view.runId)
    return saved
  } catch {
    reportCache?.('write_failed')
    return view
  }
}

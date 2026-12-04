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

export async function readPlayerQuiz(cache: GameCache, scope: QuizScope, ref: QuizRef, fetchView: () => Promise<QuizPlayerView>, checkedInAt?: string | null) {
  const key = prefix(scope, ref.revisionId)
  const index = `${key}:visit:${encodeURIComponent(checkedInAt ?? 'provisional')}`
  let view: QuizPlayerView
  try {
    view = await fetchView()
    if (view.baseId !== scope.baseId || view.quizId !== ref.quizId || view.revisionId !== ref.revisionId) {
      throw new ApiError({ status: 409, code: 'QUIZ_REVISION_STALE', message: 'Quiz changed' })
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      const run = await cache.load<string>(index)
      const hit = run && await cache.load<QuizPlayerView>(`${key}:${encodeURIComponent(run.snapshot)}`)
      if (hit && hit.snapshot.quizId === ref.quizId) return hit.snapshot
    } else if (error instanceof ApiError && [401, 403, 404, 409].includes(error.status)) {
      await cache.clear(index)
    }
    throw error
  }
  const saved = await cache.save(`${key}:${encodeURIComponent(view.runId)}`, view.team.slotVersion, view)
  await cache.save(index, 0, view.runId)
  return saved
}

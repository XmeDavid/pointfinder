import type { HttpClient } from './http'
import type { ChoiceOption, EntityId, PlayerChoiceOption } from './types'

export interface QuizRef { quizId: EntityId; revisionId: EntityId }
export interface QuizImage { resourceId: EntityId; alt: string }
export interface QuizPlayerQuestion {
  id: EntityId; promptHtml: string; image?: QuizImage | null; kind: 'single_choice' | 'multiple_choice'; options: PlayerChoiceOption[]
}
export interface QuizQuestion extends Omit<QuizPlayerQuestion, 'options'> { weight: number; options: ChoiceOption[] }
export interface QuizConfig { challengeId: EntityId; minPassMarks: number; questions: QuizQuestion[] }
export interface QuizDefinition extends QuizConfig, QuizRef { baseId: EntityId }
export interface QuizPlayerView extends QuizRef {
  baseId: EntityId; challengeId: EntityId; runId: EntityId; questions: QuizPlayerQuestion[]
  team: { slotVersion: number; state: 'available' | 'exhausted' | 'passed' | 'rescued'; attemptsRemaining: number }
}
export interface QuizAnswer { questionId: EntityId; selectedOptionIds: string[] }
export interface QuizFinalize {
  idempotencyKey: EntityId; runId: EntityId; revisionId: EntityId; challengeId: EntityId; expectedSlotVersion: number; answers: QuizAnswer[]
}
export interface QuizReceipt {
  attemptId: EntityId; baseId: EntityId; revisionId: EntityId; runId: EntityId; slotVersionUsed: number
  outcome: 'passed' | 'failed' | 'duplicate'; duplicate: boolean; completionSubmissionId: EntityId | null
}
export interface QuizAction { requestKey: EntityId; runId: EntityId; expectedSlotVersion: number; reason: string }
export interface QuizActionReceipt { actionId: EntityId; slotVersion: number }
export interface QuizStatus {
  teamId: EntityId; runId: EntityId; state: 'not_received' | 'failed' | 'retry_granted' | 'passed' | 'rescued'; slotVersion: number
  attemptsUsed: number; attemptsRemaining: number; lastReceivedAt: string | null; duplicateCount: number; completionSubmissionId: EntityId | null
}
export interface QuizAttempt {
  attemptId: EntityId; revisionId: EntityId; slotVersionUsed: number; receivedAt: string; actorName: string | null
  earnedMarks: number; maxMarks: number; passed: boolean; effectivePass: boolean; counted: boolean; receivedAsDuplicate: boolean
  questions: (QuizAnswer & { earnedMarks: number })[]
}
export interface QuizAudit { actionId: EntityId; kind: 'retry' | 'rescue' | 'pass' | 'fail' | 'swap'; attemptId: EntityId | null; actorName: string; reason: string; createdAt: string }
export interface QuizPage<T> { items: T[]; nextCursor: EntityId | null }
export interface QuizDetail extends QuizPage<QuizAttempt> { definition: QuizDefinition; actions: QuizAudit[]; runId: EntityId; slotVersion: number }

export function quizEndpoints(http: Pick<HttpClient, 'get' | 'put' | 'post' | 'delete'>) {
  const segment = encodeURIComponent
  const base = (game: string, id: string) => `/api/games/${segment(game)}/bases/${segment(id)}/quiz`
  const team = (game: string, id: string, host: string) => `/api/games/${segment(game)}/teams/${segment(id)}/bases/${segment(host)}/quiz`
  const player = (game: string, id: string) => `/api/player/games/${segment(game)}/bases/${segment(id)}/quiz`
  return {
    capabilities: (game: string) => http.get<{ authoringEnabled: boolean }>(`/api/games/${segment(game)}/quizzes/capabilities`),
    definition: (game: string, id: string) => http.get<QuizDefinition & { editsLocked?: boolean }>(base(game, id)),
    save: (game: string, id: string, body: QuizConfig, revision: EntityId | null) => http.put<QuizDefinition>(base(game, id), body,
      { headers: revision === null ? { 'If-None-Match': '*' } : { 'If-Match': `"${revision}"` } }),
    detach: (game: string, id: string, revision: EntityId) => http.delete(base(game, id), { headers: { 'If-Match': `"${revision}"` } }),
    player: (game: string, id: string) => http.get<QuizPlayerView>(player(game, id)),
    finalize: (game: string, id: string, body: QuizFinalize, signal?: AbortSignal) => http.post<QuizReceipt>(`${player(game, id)}/attempts`, body, { signal }),
    teams: (game: string, id: string, cursor?: string, limit?: number) => http.get<QuizPage<QuizStatus>>(`${base(game, id)}/teams`, { query: { cursor, limit } }),
    attempts: (game: string, teamId: string, host: string, cursor?: string, limit?: number) => http.get<QuizDetail>(`${team(game, teamId, host)}/attempts`, { query: { cursor, limit } }),
    grant: (game: string, teamId: string, host: string, body: QuizAction) => http.post<QuizActionReceipt>(`${team(game, teamId, host)}/retry-grants`, body),
    decide: (game: string, teamId: string, host: string, attempt: EntityId, decision: 'pass' | 'fail' | 'swap', body: QuizAction) =>
      http.post<QuizActionReceipt>(`${team(game, teamId, host)}/attempts/${segment(attempt)}/${decision}`, body),
  }
}

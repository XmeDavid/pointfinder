import { ApiError, type CheckInResponse, type PlayerSnapshotResponse, type PlayerSnapshotSubmissionSummary, type QuizReceipt, type SubmissionResponse } from '@pointfinder/api'
import type { PendingAction, PendingActionBase, QuizInput } from './queue'
import { statusFromSubmission } from './progress'

type ReceiptBase = Pick<PendingActionBase, 'id' | 'baseId' | 'gameId' | 'playerId' | 'createdAt' | 'sequence' | 'revision'> & { state: 'acknowledged'; coveredAtVersion?: number }
export type QueueReceipt = ReceiptBase & (
  | { type: 'check_in'; checkInId?: string; checkedInAt: string }
  | { type: 'base_quiz'; teamId: string; quizReceipt: QuizReceipt; payloadHash?: string }
  | { type: 'submission'; teamId: string; submission: PlayerSnapshotSubmissionSummary & Pick<SubmissionResponse, 'status' | 'submittedAt'> }
)

export type ObservedSnapshot = PlayerSnapshotResponse & { coveredReceiptIds?: string[] }

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const timestamp = (value: unknown): value is string => nonempty(value) && Number.isFinite(Date.parse(value))

function fileIdentity(url: string): string {
  return url.trim().replace(/^\/(?:uploads|api\/player\/files)\/([^/]+)\/([^/]+)$/, '/api/games/$1/files/$2')
}

function requestedChoices(ids: string[]) {
  const choices = new Set<string>()
  for (const id of ids) {
    if (id == null || Array.from(id).every(isJavaWhitespace)) continue
    let start = 0, end = id.length
    while (start < end && id.charCodeAt(start) <= 32) start++
    while (end > start && id.charCodeAt(end - 1) <= 32) end--
    choices.add(id.slice(start, end))
  }
  return choices
}

function isJavaWhitespace(character: string) {
  const code = character.charCodeAt(0)
  return (code >= 9 && code <= 13) || (code >= 28 && code <= 32) ||
    (/\p{Z}/u.test(character) && !/[\u00a0\u2007\u202f]/u.test(character))
}

/**
 * The one submission that speaks for the team at a base, as the backend picks it
 * (`BaseStatus.decidingSubmission`): the newest names the challenge, and for that
 * challenge a completion outranks anything sent after it.
 */
export function decidingSubmission<S extends PlayerSnapshotSubmissionSummary>(submissions: S[], baseId: string): S | undefined {
  const newestFirst = submissions.filter(s => s.baseId === baseId).sort((a, b) => compareInstants(b.submittedAt, a.submittedAt))
  const newest = newestFirst[0]
  return newestFirst.find(s => s.challengeId === newest?.challengeId && isCompletion(s.status)) ?? newest
}

export const isCompletion = (status?: string | null): boolean => status === 'approved' || status === 'correct'

export function compareInstants(left?: string | null, right?: string | null): number {
  if (!timestamp(left)) return timestamp(right) ? -1 : 0
  if (!timestamp(right)) return 1
  const milliseconds = Date.parse(left) - Date.parse(right)
  if (milliseconds) return milliseconds
  const nanos = (instant: string) => (instant.match(/\.(\d+)/)?.[1] ?? '').padEnd(9, '0')
  return nanos(left).localeCompare(nanos(right))
}

export async function quizPayloadHash(input: QuizInput): Promise<string> {
  const { runId, revisionId, expectedSlotVersion, answers } = input.quizAttempt
  const data = [input.id, input.playerId, input.teamId, input.gameId, input.baseId, input.challengeId, runId, revisionId, expectedSlotVersion,
    answers.map(answer => [answer.questionId, answer.selectedOptionIds])]
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data)))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function receiptFor(action: PendingAction, response: CheckInResponse | SubmissionResponse | QuizReceipt | undefined, teamId?: string | null): QueueReceipt {
  const invalid = () => new ApiError({ status: 0, code: 'INVALID_RESPONSE', message: 'No matching acknowledgement received' })
  if (!response || typeof response !== 'object' || response.baseId !== action.baseId ||
      ('gameId' in response && response.gameId !== action.gameId) ||
      ('playerId' in response && action.playerId && response.playerId !== action.playerId) ||
      ('teamId' in response && teamId && response.teamId !== teamId)) throw invalid()
  const { id, gameId, baseId, createdAt, playerId, sequence } = action
  const base = { state: 'acknowledged' as const, id, gameId, baseId, createdAt, playerId, sequence }
  if (action.type === 'check_in') {
    if (!('checkInId' in response) || !nonempty(response.checkInId) || !timestamp(response.checkedInAt)) throw invalid()
    return { ...base, type: 'check_in', checkInId: response.checkInId, checkedInAt: response.checkedInAt }
  }
  if (action.submissionKind === 'base_quiz') {
    const { runId, revisionId, expectedSlotVersion } = action.quizAttempt
    if (!('attemptId' in response) || !nonempty(response.attemptId) || response.runId !== runId || response.revisionId !== revisionId ||
        response.slotVersionUsed !== expectedSlotVersion || !['passed', 'failed', 'duplicate'].includes(response.outcome) ||
        response.duplicate !== (response.outcome === 'duplicate') || (response.outcome === 'passed' ? !nonempty(response.completionSubmissionId) : response.completionSubmissionId != null)) throw invalid()
    return { ...base, type: 'base_quiz', teamId: action.teamId, quizReceipt: response }
  }
  if (!('id' in response) || !nonempty(response.id) || response.challengeId !== action.challengeId || !nonempty(response.teamId) ||
      !['pending', 'approved', 'correct', 'rejected'].includes(response.status) || !timestamp(response.submittedAt) ||
      typeof response.answer !== 'string' || (!action.selectedOptionIds?.length && response.answer !== action.answer) ||
      ('idempotencyKey' in response && response.idempotencyKey !== action.id)) throw invalid()
  const { challengeId, status, submittedAt, fileUrl, fileUrls } = response
  if ((fileUrl != null && !nonempty(fileUrl)) || (fileUrls != null && (!Array.isArray(fileUrls) || !fileUrls.every(nonempty)))) throw invalid()
  const received = (fileUrls?.length ? fileUrls : fileUrl ? [fileUrl] : []).map(fileIdentity)
  const expected = [...(action.fileUrls ?? []), ...(action.media ?? []).map(item => item.fileUrl)]
  if (received.length !== expected.length || expected.some((url, index) => !nonempty(url) || fileIdentity(url) !== received[index]) ||
      (fileUrl && fileIdentity(fileUrl) !== received[0])) throw invalid()
  if (response.selectedOptionIds != null) {
    if (!Array.isArray(response.selectedOptionIds)) throw invalid()
    const requested = requestedChoices(action.selectedOptionIds ?? [])
    const selected = new Set(response.selectedOptionIds)
    if (selected.size !== requested.size || [...selected].some(id => !requested.has(id))) throw invalid()
  }
  return { ...base, type: 'submission', teamId: response.teamId, submission: { id: response.id, baseId, challengeId, status, submittedAt } }
}

export function receiptCovered(snapshot: PlayerSnapshotResponse, receipt: QueueReceipt): boolean {
  if (snapshot.game.id !== receipt.gameId || receipt.type === 'base_quiz') return false
  if (receipt.type === 'submission') return snapshot.team?.id === receipt.teamId && snapshot.submissions.some(submission => submission.id === receipt.submission.id)
  return snapshot.progress.some(base => base.baseId === receipt.baseId && !!base.checkedInAt)
}

export function applicableReceipts(snapshot: ObservedSnapshot, receipts: QueueReceipt[]): QueueReceipt[] {
  const captured = new Set(snapshot.coveredReceiptIds)
  return receipts.filter(receipt => receipt.type !== 'base_quiz' && receipt.gameId === snapshot.game.id && !captured.has(receipt.id) &&
    (receipt.coveredAtVersion === undefined || snapshot.stateVersion < receipt.coveredAtVersion) && !receiptCovered(snapshot, receipt) &&
    (receipt.type === 'check_in' || receipt.teamId === snapshot.team?.id))
}

export function overlayReceipts(snapshot: ObservedSnapshot, receipts: QueueReceipt[]): PlayerSnapshotResponse {
  let result = snapshot
  for (const receipt of applicableReceipts(snapshot, receipts)) {
    if (receipt.type === 'check_in') {
      result = { ...result, progress: result.progress.map(base => base.baseId !== receipt.baseId ? base : {
        ...base, checkedInAt: base.checkedInAt ?? receipt.checkedInAt, status: base.status === 'not_visited' ? 'checked_in' : base.status,
      }) }
    } else if (receipt.type === 'submission') {
      const submission = receipt.submission
      const submissions = [submission, ...result.submissions]
      const decides = decidingSubmission(submissions, receipt.baseId) === submission
      result = {
        ...result, submissions,
        progress: !decides ? result.progress : result.progress.map(base => base.baseId !== receipt.baseId || (base.challengeId && base.challengeId !== submission.challengeId) ? base : {
          ...base, status: statusFromSubmission(submission.status), submissionStatus: submission.status,
        }),
      }
    }
  }
  return result
}

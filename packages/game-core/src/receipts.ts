import { ApiError, type CheckInResponse, type PlayerSnapshotResponse, type PlayerSnapshotSubmissionSummary, type SubmissionResponse } from '@pointfinder/api'
import type { PendingAction, PendingActionBase } from './queue'
import { statusFromSubmission } from './progress'

type ReceiptBase = Pick<PendingActionBase, 'id' | 'baseId' | 'gameId' | 'playerId' | 'createdAt' | 'sequence' | 'revision'> & { state: 'acknowledged'; coveredAtVersion?: number }
export type QueueReceipt = ReceiptBase & (
  | { type: 'check_in'; checkInId?: string; checkedInAt: string }
  | { type: 'submission'; teamId: string; submission: PlayerSnapshotSubmissionSummary & Pick<SubmissionResponse, 'status' | 'submittedAt'> }
)

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

export function receiptFor(action: PendingAction, response: CheckInResponse | SubmissionResponse, teamId?: string | null): QueueReceipt {
  const invalid = () => new ApiError({ status: 0, code: 'INVALID_RESPONSE', message: 'No matching acknowledgement received' })
  if (!response || typeof response !== 'object' || response.baseId !== action.baseId ||
      ('gameId' in response && response.gameId !== action.gameId) ||
      ('playerId' in response && action.playerId && response.playerId !== action.playerId) ||
      ('teamId' in response && teamId && response.teamId !== teamId)) throw invalid()
  const { id, gameId, baseId, createdAt, playerId, sequence } = action
  const base = { state: 'acknowledged' as const, id, gameId, baseId, createdAt, playerId, sequence }
  if (action.type === 'check_in') {
    if (!('checkInId' in response) || !nonempty(response.checkInId) || !nonempty(response.checkedInAt)) throw invalid()
    return { ...base, type: 'check_in', checkInId: response.checkInId, checkedInAt: response.checkedInAt }
  }
  if (!('id' in response) || !nonempty(response.id) || response.challengeId !== action.challengeId || !nonempty(response.teamId) ||
      !['pending', 'approved', 'correct', 'rejected'].includes(response.status) || !nonempty(response.submittedAt) ||
      ('idempotencyKey' in response && response.idempotencyKey !== action.id)) throw invalid()
  const { challengeId, status, submittedAt, fileUrl, fileUrls } = response
  return { ...base, type: 'submission', teamId: response.teamId, submission: { id: response.id, baseId, challengeId, status, submittedAt, fileUrl, fileUrls } }
}

export function receiptCovered(snapshot: PlayerSnapshotResponse, receipt: QueueReceipt): boolean {
  if (snapshot.game.id !== receipt.gameId) return false
  if (receipt.type === 'submission') return snapshot.team?.id === receipt.teamId && snapshot.submissions.some(submission => submission.id === receipt.submission.id)
  return snapshot.progress.some(base => base.baseId === receipt.baseId && !!base.checkedInAt)
}

export function overlayReceipts(snapshot: PlayerSnapshotResponse, receipts: QueueReceipt[]): PlayerSnapshotResponse {
  let result = snapshot
  for (const receipt of receipts) {
    if (snapshot.game.id !== receipt.gameId || (receipt.coveredAtVersion !== undefined && snapshot.stateVersion >= receipt.coveredAtVersion) || receiptCovered(snapshot, receipt)) continue
    if (receipt.type === 'check_in') {
      result = { ...result, progress: result.progress.map(base => base.baseId === receipt.baseId ? { ...base, checkedInAt: base.checkedInAt ?? receipt.checkedInAt, status: base.status === 'not_visited' ? 'checked_in' : base.status } : base) }
    } else if (receipt.teamId === snapshot.team?.id) {
      const submission = receipt.submission
      const newer = result.submissions.some(other => other.baseId === submission.baseId && (other.submittedAt ?? '') > submission.submittedAt)
      result = { ...result, submissions: [submission, ...result.submissions], progress: newer ? result.progress : result.progress.map(base => base.baseId === receipt.baseId && (!base.challengeId || base.challengeId === submission.challengeId) ? { ...base, status: statusFromSubmission(submission.status), submissionStatus: submission.status } : base) }
    }
  }
  return result
}

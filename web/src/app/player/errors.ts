import { ApiError } from '@pointfinder/api'
import type { TFunction } from 'i18next'

/** Check-in refusals the player can act on. Distances come from the server's detail map. */
const CHECK_IN_CODES = new Set([
  'CHECK_IN_METHOD_MISMATCH',
  'CHECK_IN_TOKEN_INVALID',
  'CHECK_IN_FIX_TOO_COARSE',
  'CHECK_IN_FIX_STALE',
  'CHECK_IN_OUT_OF_RANGE',
  'CHECK_IN_CLAIM_NOT_DWELLED',
])

/** Refusals the player can understand without the server's English wording. */
const EXPLAINED_CODES = new Set([
  'CHOICE_ALREADY_ANSWERED',
  'CHOICE_SELECTION_INVALID',
  'ACCOUNT_BLOCKED',
  'GAME_ENDED',
  'GAME_NOT_ACTIVE',
  'RATE_LIMITED',
  'QUOTA_PLAYERS_PER_GAME_EXCEEDED',
  'QUOTA_FILE_SIZE_EXCEEDED',
  'UPLOAD_FILE_TOO_LARGE',
  'UPLOAD_GAME_CAPACITY',
  'UPLOAD_SESSION_EXPIRED',
  'QUIZ_CLOSED',
  'QUIZ_KEY_REUSED',
  'QUIZ_REVISION_STALE',
  'QUIZ_RUN_STALE',
  'QUIZ_SLOT_STALE',
])

function rounded(value: string | undefined): string {
  const n = Number(value)
  return Number.isFinite(n) ? String(Math.round(n)) : '?'
}

/** Map an API failure to something a scout can read. Unknown codes fall back to the server message. */
export function describeError(err: unknown, t: TFunction): string {
  if (err instanceof ApiError) {
    if (err.code && CHECK_IN_CODES.has(err.code)) {
      return t(`errors.${err.code}`, {
        distance: rounded(err.fieldErrors.distanceM),
        allowed: rounded(err.fieldErrors.allowedM),
      })
    }
    if (err.code && EXPLAINED_CODES.has(err.code)) return t(`errors.${err.code}`)
    switch (err.code) {
      case 'REJOIN_CODE_INVALID_OR_EXPIRED': return t('join.rejoinExpired')
      case 'GUEST_RESUME_INVALID': return t('join.resumeUnavailable')
      case 'INVALID_JOIN_CODE':
        return t('join.invalidCode')
      case 'DEVICE_ALREADY_IN_DIFFERENT_TEAM':
        return t('join.deviceInOtherTeam')
      case 'NO_PARTICIPATION_FOUND':
        return t('recover.notFound')
      case 'EMAIL_ALREADY_TAKEN':
        return t('account.emailTaken')
      case 'PLAYER_ALREADY_LINKED':
        return t('account.alreadyLinked')
      case 'TUTORIAL_PRACTICE_GAME_PLAYER_LIMIT':
        return t('join.practiceFull')
      case 'TEAM_FULL':
        return t('join.teamFull')
      case 'INVALID_CREDENTIALS':
        return t('login.invalid')
    }
    if (err.status === 401) return t('login.invalid')
    if (err.status === 0) return t('common.offline')
    return err.message || t('common.unknownError')
  }
  return err instanceof Error && err.message ? err.message : t('common.unknownError')
}

/** The same mapping for a queued action's stored failure, which has no ApiError instance. */
export function describeFailedAction(
  code: string | null | undefined,
  details: Record<string, string> | undefined,
  fallback: string | null | undefined,
  t: TFunction,
): string {
  if (code === 'QUIZ_REVISION_STALE') return t('quiz.staleRevision')
  if (code === 'QUIZ_RUN_STALE') return t('quiz.staleRun')
  if (code === 'MEDIA_RESELECT_REQUIRED') return t('solve.reselectMedia')
  if (code === 'ROUTE_INTAKE_INTERRUPTED') return t('baseOrder.rescan')
  if (code && CHECK_IN_CODES.has(code)) {
    return t(`errors.${code}`, { distance: rounded(details?.distanceM), allowed: rounded(details?.allowedM) })
  }
  if (code && EXPLAINED_CODES.has(code)) return t(`errors.${code}`)
  return fallback || t('common.unknownError')
}

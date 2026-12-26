const REASONS: Record<string, string> = {
  blocked: 'errors.ACCOUNT_BLOCKED',
  inviteUsed: 'auth.sso.inviteGone',
  inviteFull: 'auth.sso.inviteFull',
}

/** The words for an `authError` in the address. Anybody can write one there, so an unknown one gets the plain sentence. */
export function ssoFailure(reason: string): string {
  return Object.hasOwn(REASONS, reason) ? REASONS[reason] : 'auth.sso.failed'
}

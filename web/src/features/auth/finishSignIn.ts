import { ApiError } from '@pointfinder/api'
import axios from '@/platform/axios'
import type { AppServices } from '@/app/player/client'
import { forgetPendingSignIn, ownPath, pendingSignIn } from '@/lib/auth/oidc'
import { useAuthStore } from '@/lib/auth/store'
import { isNative } from '@/platform/runtime'
import type { User } from '@/types'

/** `gone`: the code is used up or was never ours, so only a new sign-in helps. */
export type FinishFailure = 'offline' | 'gone' | 'failed'
export interface Finished { to: string; state: unknown }

/**
 * The way back from the login service. An organizer in a browser returns with the refresh cookie.
 * Everybody else returns with a one-time code, traded here for a session that goes to the account
 * store: a guest's game, queue and device id are never touched, and no token crosses between the
 * two stores (OW-01).
 */
async function finish({ account }: AppServices, search: string, hash: string): Promise<Finished> {
  const handoff = new URLSearchParams(hash.replace(/^#/, '')).get('handoff')
  const organizers = useAuthStore.getState()
  if (!handoff) {
    const pending = await pendingSignIn()
    await organizers.openCookieSession()
    await forgetPendingSignIn()
    return { to: ownPath(new URLSearchParams(search).get('next')), state: pending?.state ?? null }
  }
  const pending = await pendingSignIn()
  if (!pending) throw new ApiError({ status: 400, code: 'HANDOFF_INVALID', message: 'No sign-in is waiting here' })
  const { next, ...session } = await account.exchange(handoff, pending.verifier)
  // Only a phone gets an organizer this way: its operator session lives in the secure store.
  if (isNative() && pending.intent !== 'account' && session.user.role !== 'participant') {
    await organizers.adoptSession({ ...session, user: session.user as User })
  } else {
    await account.session.setOperator(session)
    // A player account left over in the organizer store has no home there.
    if (organizers.user?.role === 'participant') organizers.handleAuthFailure()
  }
  await forgetPendingSignIn()
  return { to: ownPath(next), state: pending.state }
}

const running = new Map<string, Promise<Finished>>()

/** The code works once, so two callers for the same address share one trip. */
export function finishSignIn(services: AppServices, search: string, hash: string): Promise<Finished> {
  const key = search + hash
  let trip = running.get(key)
  if (!trip) {
    trip = finish(services, search, hash).finally(() => running.delete(key))
    running.set(key, trip)
  }
  return trip
}

export function finishFailure(error: unknown): FinishFailure {
  const status = error instanceof ApiError ? error.status : axios.isAxiosError(error) ? (error.response?.status ?? 0) : null
  if (status === 0) return 'offline'
  return status !== null && status >= 400 && status < 500 && status !== 429 ? 'gone' : 'failed'
}

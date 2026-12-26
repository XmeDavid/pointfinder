import { useQuery, queryOptions } from '@tanstack/react-query'
import axios from '@/platform/axios'
import i18n from '@/i18n'
import { kv } from '@/platform'
import { API_URL } from '@/platform/config'
import { leaveFor, openExternal } from '@/platform/navigation'
import { isNative } from '@/platform/runtime'

/**
 * Sign-in through the shared login service. The server decides whether it is on; without it every
 * page keeps its own password form. Guests who join with a team code never come through here.
 */
export interface SignInConfig {
  enabled: boolean
  /** Passwords still work too, for apps from before the login service. */
  passwordLogin: boolean
  /** Where people change their name and email, manage passkeys and sign out everywhere. */
  accountUrl: string | null
}

export type SignInIntent = 'login' | 'account' | 'register_operator' | 'invite'

export interface SignInRequest {
  /** `account` keeps the result in the player app's account store; the others may end as an organizer. */
  intent: SignInIntent
  /** Where to go afterwards. */
  next?: string
  inviteToken?: string
  /** Ask who is there, even when the login service still remembers somebody. */
  anotherAccount?: boolean
  /** The guest whose game is saved to the account on return. */
  guest?: string
  /** Router state for `next`, such as the tag that is waiting for a team. */
  state?: unknown
}

/** What this tab, or the app on a phone, remembers until the person is back. */
export interface PendingSignIn {
  verifier: string
  intent: SignInIntent
  next: string | null
  inviteToken: string | null
  state: unknown
  at: number
}

const CONFIG_KEY = 'pf.signIn.config'
const PENDING_KEY = 'pf.signIn.pending'
const GUEST_KEY = 'pf.signIn.guest'
const JUMP_KEY = 'pf.signIn.jumpedAt'
/** As long as the server keeps the attempt open. */
const LIFETIME_MS = 60 * 60_000
const JUMP_PAUSE_MS = 30_000

// ---------------------------------------------------------------------------
// Which sign-in this server offers
// ---------------------------------------------------------------------------

/** The last answer, so a page can draw at once and still knows it offline. */
export function knownSignInConfig(): SignInConfig | undefined {
  try {
    const known = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as SignInConfig | null
    return known && typeof known.enabled === 'boolean' ? known : undefined
  } catch {
    return undefined
  }
}

async function fetchSignInConfig(): Promise<SignInConfig> {
  let config: SignInConfig = { enabled: false, passwordLogin: true, accountUrl: null }
  try {
    const { data } = await axios.get(`${API_URL}/auth/oidc/config`, { timeout: 10_000 })
    if (data?.enabled === true) config = { enabled: true, passwordLogin: data.passwordLogin === true, accountUrl: typeof data.accountUrl === 'string' ? data.accountUrl : null }
  } catch (error) {
    // A server from before the login service does not know the address. Anything else says nothing about it.
    if (!axios.isAxiosError(error) || error.response?.status !== 404) throw error
  }
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(config)) } catch { /* private window */ }
  return config
}

export const signInConfigQuery = () => queryOptions({
  queryKey: ['auth', 'sign-in-config'],
  queryFn: fetchSignInConfig,
  staleTime: 5 * 60_000,
  initialData: knownSignInConfig,
  initialDataUpdatedAt: 0,
})

export function useSignInMode() {
  const { data, isError, isFetching, refetch } = useQuery(signInConfigQuery())
  const mode: 'loading' | 'unreachable' | 'oidc' | 'password' = data ? (data.enabled ? 'oidc' : 'password') : isError ? 'unreachable' : 'loading'
  return { mode, passwordLogin: data?.passwordLogin ?? false, accountUrl: data?.accountUrl ?? null, retrying: isFetching, retry: () => void refetch() }
}

// ---------------------------------------------------------------------------
// Going there by itself
// ---------------------------------------------------------------------------

let signingOut = false

/** From here on, only a tap starts a sign-in: a page that notices the lost session must not sign the person back in. */
export function stopJumping(): void {
  signingOut = true
}
export function isSigningOut(): boolean {
  return signingOut
}
export function resumeJumping(): void {
  signingOut = false
}

/** One automatic trip per half minute, so a sign-in that keeps failing ends on a page with a button. */
export function mayJump(): boolean {
  if (signingOut) return false
  try {
    return Date.now() - Number(sessionStorage.getItem(JUMP_KEY) ?? 0) > JUMP_PAUSE_MS
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// There and back
// ---------------------------------------------------------------------------

/** The app may be closed while the browser is open, so a phone remembers on disk and a browser per tab. */
const memory = {
  get: async (key: string) => (isNative() ? kv.get(key) : sessionStorage.getItem(key)),
  set: async (key: string, value: string) => (isNative() ? kv.set(key, value) : sessionStorage.setItem(key, value)),
  remove: async (key: string) => (isNative() ? kv.remove(key) : sessionStorage.removeItem(key)),
}

async function recall<T extends { at: number }>(key: string): Promise<T | null> {
  try {
    const value = JSON.parse((await memory.get(key)) ?? 'null') as T | null
    return value && Date.now() - value.at < LIFETIME_MS ? value : null
  } catch {
    return null
  }
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Leaves for the login service. On a phone the browser opens and the app stays where it is. */
export async function startSignIn(request: SignInRequest, automatic = false): Promise<void> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  const at = Date.now()
  const pending: PendingSignIn = { verifier, intent: request.intent, next: request.next ?? null, inviteToken: request.inviteToken ?? null, state: request.state ?? null, at }
  await memory.set(PENDING_KEY, JSON.stringify(pending))
  if (request.guest) await memory.set(GUEST_KEY, JSON.stringify({ playerId: request.guest, at }))
  else await memory.remove(GUEST_KEY)

  const url = new URL(`${API_URL}/auth/oidc/start`, window.location.origin)
  url.searchParams.set('intent', request.intent)
  url.searchParams.set('challenge', challenge)
  url.searchParams.set('locale', (i18n.resolvedLanguage ?? 'en').slice(0, 2))
  if (request.next) url.searchParams.set('next', request.next)
  if (request.inviteToken) url.searchParams.set('inviteToken', request.inviteToken)
  if (request.anotherAccount) url.searchParams.set('anotherAccount', 'true')
  if (automatic) sessionStorage.setItem(JUMP_KEY, String(at))
  else resumeJumping()
  if (isNative()) {
    url.searchParams.set('platform', 'native')
    await openExternal(url.href)
  } else {
    // Without a history entry of its own, Back leaves the page that only passes people on.
    leaveFor(url.href, automatic)
  }
}

export function pendingSignIn(): Promise<PendingSignIn | null> {
  return recall<PendingSignIn>(PENDING_KEY)
}
export async function forgetPendingSignIn(): Promise<void> {
  await memory.remove(PENDING_KEY)
}

/** True once, for the guest who left to save this game. */
export async function takeGuestToSave(playerId: string): Promise<boolean> {
  const saved = await recall<{ playerId: string; at: number }>(GUEST_KEY)
  if (saved?.playerId !== playerId) return false
  await memory.remove(GUEST_KEY)
  return true
}

/** A path of this site: a second slash or a backslash would resolve to another host. */
export function ownPath(next: string | null | undefined, fallback = '/dashboard'): string {
  return next && /^\/(?![/\\])/.test(next) ? next : fallback
}

/** The page that explains a failed sign-in and offers the next try. */
export function failurePath(reason: string, pending: PendingSignIn | null): string {
  const query = new URLSearchParams({ authError: reason })
  if (pending?.intent === 'invite' && pending.inviteToken) return `/register/${encodeURIComponent(pending.inviteToken)}?${query}`
  if (pending?.next) query.set('next', pending.next)
  return `${pending?.intent === 'account' ? '/join/account' : '/login'}?${query}`
}

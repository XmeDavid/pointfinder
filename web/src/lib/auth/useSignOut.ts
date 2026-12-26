import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useServices } from '@/app/player/services'
import { leaveFor, openExternal } from '@/platform/navigation'
import { isNative, isNativeEntry } from '@/platform/runtime'
import { knownSignInConfig, resumeJumping, stopJumping } from './oidc'
import { useAuthStore, type SignOutResult } from './store'

/** Ends the sign-in at the login service too. In the app a browser opens for it. */
async function endThere(url: string): Promise<void> {
  if (isNative()) await openExternal(url).catch(() => {})
  else leaveFor(url, true)
}

/**
 * Signing out from the organizer menu or from the player app. Both may hold the same sign-in of the
 * login service, and the server ends that as a whole, so the other store lets go of it as well. A
 * joined game never does: the guest's session, queue and caches stay.
 */
export function useSignOut() {
  const { account } = useServices()
  const navigate = useNavigate()

  const signOutOrganizer = useCallback(async () => {
    const organizers = useAuthStore.getState()
    const person = organizers.user?.id
    const ended = organizers.logout()
    const shared = knownSignInConfig()?.enabled ?? false
    navigate(isNativeEntry() ? '/' : shared ? '/signed-out' : '/login', { state: shared ? { signingOut: true } : null })
    const result = await ended
    if (result.logoutUrl) {
      const signedIn = account.session.current
      if (signedIn.kind === 'operator' && signedIn.userId === person) await account.session.logout()
      await endThere(result.logoutUrl)
    } else if (shared && !isNativeEntry()) {
      navigate('/signed-out', { replace: true, state: { unreachable: !result.reached } })
    }
    if (isNative()) resumeJumping()
  }, [account, navigate])

  const signOutAccount = useCallback(async (): Promise<SignOutResult> => {
    const signedIn = account.session.current
    stopJumping()
    const result = await account.signOut()
    if (result.logoutUrl) {
      const organizers = useAuthStore.getState()
      if (signedIn.kind === 'operator' && organizers.user?.id === signedIn.userId) organizers.handleAuthFailure()
      await endThere(result.logoutUrl)
    } else if (!result.reached && knownSignInConfig()?.enabled && !isNative()) {
      navigate('/signed-out', { state: { unreachable: true } })
    }
    if (isNative()) resumeJumping()
    return result
  }, [account, navigate])

  return { signOutOrganizer, signOutAccount }
}

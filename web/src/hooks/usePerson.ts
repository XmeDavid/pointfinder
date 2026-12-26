import { useAccountSession, useAuth } from '@/app/player/services'
import { useAuthStore } from '@/lib/auth/store'

/**
 * Who is here. An organizer session, an account session from the player entry and a guest in a
 * game can each open the signed-in pages, so every page asks this instead of one of the stores.
 */
export function usePerson() {
  const user = useAuthStore((s) => s.user)
  const account = useAccountSession()
  const player = useAuth()
  const organizer = !!user && user.role !== 'participant'
  // OW-01: an account session may organize too; its organizer session is exchanged on entry.
  const organizerByAccount = !user && account.kind === 'operator' && account.role !== 'participant'
  return {
    user,
    signedIn: !!user || account.kind === 'operator',
    organizer,
    organizerByAccount,
    canOrganize: organizer || organizerByAccount,
    name: user?.name ?? (account.kind === 'operator' ? account.userName : player.kind === 'player' ? player.displayName : ''),
  }
}

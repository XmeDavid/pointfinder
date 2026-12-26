import { useEffect } from 'react'
import { useServices } from '@/app/player/services'
import { getDeviceId } from '@/app/player/device'
import type { AppServices } from '@/app/player/client'
import { useAuthStore } from '@/lib/auth/store'

const localDesign = import.meta.env.DEV && import.meta.env.VITE_LOCAL_DESIGN === true
let bootstrap: Promise<void> | undefined

/** Signs the design account in and puts it in the first game of the seeded catalog. */
async function openDesignAccount({ account, client }: AppServices) {
  const credentials = ['david@pointfinder.local', 'Trailhead2026!'] as const
  if (!useAuthStore.getState().isAuthenticated) await useAuthStore.getState().login(...credentials)
  if (account.session.current.kind !== 'operator') await account.signIn(...credentials)
  if (client.session.current.kind === 'player') return
  const response = await fetch('/__local-design/catalog')
  if (!response.ok) throw new Error('Could not load local games')
  const [game]: { joinCode: string }[] = await response.json()
  // Joining with the account recovers the same participation instead of creating duplicates.
  if (game) await client.session.setPlayer(await account.api.account.join({ joinCode: game.joinCode, displayName: 'David', deviceId: await getDeviceId() }))
}

/** Explicit opt-in local server, real sessions and API data. Never runs in a production build. */
export function useLocalDesign() {
  const services = useServices()
  useEffect(() => {
    if (!localDesign) return
    bootstrap ??= openDesignAccount(services).catch((error) => {
      bootstrap = undefined
      console.error(error)
    })
  }, [services])
}

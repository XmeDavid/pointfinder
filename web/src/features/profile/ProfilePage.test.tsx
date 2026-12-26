import { beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { accountAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import { useAuthStore } from '@/lib/auth/store'
import { server } from '@/test/msw/server'
import { ProfilePage } from './ProfilePage'

const openExternal = vi.hoisted(() => vi.fn())
vi.mock('@/platform/navigation', () => ({ leaveFor: vi.fn(), openExternal }))
vi.mock('@/features/user-home/ExplorerProfile', () => ({ ExplorerProfile: () => null }))

const organizer = { id: 'user-1', email: 'test@example.com', name: 'Test', role: 'operator' as const, createdAt: '2026-01-01T00:00:00Z' }
const signInWith = (enabled: boolean) => server.use(http.get('/api/auth/oidc/config', () => HttpResponse.json({ enabled, passwordLogin: !enabled, accountUrl: enabled ? 'https://auth.test/' : null })))

beforeEach(() => {
  localStorage.clear()
  openExternal.mockClear()
  useAuthStore.setState({ user: organizer, isAuthenticated: true, accessToken: 'a', hasHydrated: true })
})

describe('ProfilePage', () => {
  it('sends an organizer to the login service for name, email and passkeys', async () => {
    signInWith(true)
    await renderPlayer(<ProfilePage />, { route: '/profile' })
    await userEvent.click(await screen.findByTestId('profile-manage-sign-in'))
    expect(openExternal).toHaveBeenCalledWith('https://auth.test/')
    expect(screen.getByTestId('profile-connect-older')).toHaveAttribute('href', '/connect-account?next=/profile')
    expect(screen.queryByTestId('profile-tab-security')).not.toBeInTheDocument()
    expect(document.querySelector('input')).toBeNull()
  })

  it('keeps the password tab where PointFinder has its own passwords', async () => {
    signInWith(false)
    await renderPlayer(<ProfilePage />, { route: '/profile' })
    expect(await screen.findByTestId('profile-tab-security')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('profile-manage-sign-in')).not.toBeInTheDocument())
  })

  it('lets an account that only plays sign out here', async () => {
    signInWith(true)
    useAuthStore.setState({ user: null, isAuthenticated: false })
    const { services } = await renderPlayer(<ProfilePage />, { account: accountAuth, route: '/profile' })
    await userEvent.click(await screen.findByTestId('profile-sign-out'))
    await waitFor(() => expect(services.account.session.current.kind).toBe('none'))
  })
})

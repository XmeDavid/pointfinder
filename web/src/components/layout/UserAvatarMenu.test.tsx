import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { mayJump, resumeJumping } from '@/lib/auth/oidc'
import { useAuthStore } from '@/lib/auth/store'
import { server } from '@/test/msw/server'
import { UserAvatarMenu } from './UserAvatarMenu'

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

const account = { session: { current: { kind: 'operator', userId: 'user-1' }, logout: vi.fn(async () => {}) } }
vi.mock('@/app/player/services', () => ({ useServices: () => ({ account }) }))
const leaveFor = vi.hoisted(() => vi.fn())
vi.mock('@/platform/navigation', () => ({ leaveFor, openExternal: vi.fn() }))

describe('UserAvatarMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resumeJumping()
    // The portalled menu measures itself; jsdom has no ResizeObserver.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  })

  it('offers a Tutorials entry that routes to /tutorials', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <UserAvatarMenu />
      </MemoryRouter>,
    )

    await user.click(screen.getByTestId('user-avatar-btn'))
    const item = screen.getByTestId('menu-tutorials')
    expect(item).toHaveTextContent('Tutorials')

    await user.click(item)
    expect(mockNavigate).toHaveBeenCalledWith('/tutorials')
  })

  async function signOut() {
    const user = userEvent.setup()
    useAuthStore.setState({ user: { id: 'user-1', email: 'test@example.com', name: 'Test Operator', role: 'operator', createdAt: '2026-01-01T00:00:00Z' }, isAuthenticated: true, accessToken: 'a' })
    render(<MemoryRouter><UserAvatarMenu /></MemoryRouter>)
    await user.click(screen.getByTestId('user-avatar-btn'))
    await user.click(screen.getByTestId('menu-logout'))
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  }

  it('signs out to the login page where passwords are used', async () => {
    await signOut()
    expect(mockNavigate).toHaveBeenLastCalledWith('/login', { state: null })
    expect(leaveFor).not.toHaveBeenCalled()
  })

  it('ends the sign-in at the login service, lets go of the same account in the player app, and never jumps back in', async () => {
    localStorage.setItem('pf.signIn.config', JSON.stringify({ enabled: true, passwordLogin: false, accountUrl: 'https://auth.test/' }))
    server.use(http.post('/api/auth/logout', () => HttpResponse.json({ logoutUrl: 'https://auth.test/logout?client_id=pointfinder' })))
    await signOut()
    expect(mayJump()).toBe(false)
    expect(mockNavigate).toHaveBeenCalledWith('/signed-out', { state: { signingOut: true } })
    await waitFor(() => expect(leaveFor).toHaveBeenCalledWith('https://auth.test/logout?client_id=pointfinder', true))
    expect(account.session.logout).toHaveBeenCalled()
  })

  it('says so when the server never heard of the sign-out', async () => {
    localStorage.setItem('pf.signIn.config', JSON.stringify({ enabled: true, passwordLogin: false, accountUrl: 'https://auth.test/' }))
    server.use(http.post('/api/auth/logout', () => HttpResponse.error()))
    await signOut()
    await waitFor(() => expect(mockNavigate).toHaveBeenLastCalledWith('/signed-out', { replace: true, state: { unreachable: true } }))
  })
})

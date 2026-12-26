import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { Route, Routes, MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PendingAction } from '@pointfinder/game-core'
import type { StoredAuth } from '@pointfinder/api'
import { createServices } from '@/app/player/client'
import { ServicesProvider } from '@/app/player/services'
import AccountScreen from '@/features/player/AccountScreen'
import AccountSignInScreen from '@/features/player/AccountSignInScreen'
import { accountAuth, memoryPlatform, playerAuth } from '@/features/player/test/renderPlayer'
import { GuestGuard } from '@/lib/auth/GuestGuard'
import { resumeJumping, startSignIn, stopJumping } from '@/lib/auth/oidc'
import { useAuthStore } from '@/lib/auth/store'
import { playerFixtures } from '@/test/msw/handlers/player'
import { server } from '@/test/msw/server'
import { ConnectAccountPage } from './ConnectAccountPage'
import { LoginPage } from './LoginPage'
import { OidcCompletePage } from './OidcCompletePage'
import { RegisterPage } from './RegisterPage'
import { SignedOutPage } from './SignedOutPage'

const leaveFor = vi.hoisted(() => vi.fn())
vi.mock('@/platform/navigation', () => ({ leaveFor, openExternal: vi.fn() }))

const ana = { id: 'u-ana', email: 'ana@example.com', name: 'Ana', role: 'participant', createdAt: '2026-01-01T00:00:00Z' }
const organizer = { ...ana, id: 'user-1', role: 'operator' }
const HANDOFF = 'one-time-code'
const queued = { type: 'check_in', id: 'q1', gameId: 'g1', baseId: 'b2', proof: { type: 'nfc', token: 't' }, createdAt: '2026-09-05T09:00:00Z', attempts: 0, nextAttemptAt: Date.now() + 60_000, state: 'pending' } as PendingAction

function Location() { const { pathname, search } = useLocation(); return <span data-testid="location">{pathname + search}</span> }

async function open(route: string, { auth = null, account = null, pending }: { auth?: StoredAuth | null; account?: StoredAuth | null; pending?: PendingAction[] } = {}) {
  const services = await createServices(await memoryPlatform(auth, pending, account))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={[route]}>
          <Routes>
            <Route path="/login" element={<GuestGuard allowParticipant><LoginPage /></GuestGuard>} />
            <Route path="/register/:token?" element={<GuestGuard><RegisterPage /></GuestGuard>} />
            <Route path="/auth/oidc-complete" element={<OidcCompletePage />} />
            <Route path="/signed-out" element={<SignedOutPage />} />
            <Route path="/connect-account" element={<ConnectAccountPage />} />
            <Route path="/account" element={<AccountScreen />} />
            <Route path="/join/account" element={<AccountSignInScreen />} />
            <Route path="*" element={null} />
          </Routes>
          <Location />
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  )
  return services
}
const at = () => screen.getByTestId('location').textContent
const target = () => new URL(leaveFor.mock.calls.at(-1)![0] as string)
const settled = () => new Promise((resolve) => setTimeout(resolve, 50))

/** Leaves as `request` would, then answers the exchange for it. */
async function comingBack(request: Parameters<typeof startSignIn>[0], next: string, user = ana) {
  await startSignIn(request)
  const challenge = target().searchParams.get('challenge')
  leaveFor.mockClear()
  const exchange = vi.fn()
  server.use(http.post('/api/auth/oidc/exchange', async ({ request: call }) => {
    const { handoff, verifier } = await call.json() as { handoff: string; verifier: string }
    exchange(handoff)
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
    const proof = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    if (handoff !== HANDOFF || proof !== challenge) return HttpResponse.json({ status: 400, message: 'x', code: 'HANDOFF_INVALID' }, { status: 400 })
    return HttpResponse.json({ accessToken: playerFixtures.accountToken, refreshToken: 'refresh-ana', user, next })
  }))
  return exchange
}

beforeEach(() => {
  leaveFor.mockClear()
  resumeJumping()
  useAuthStore.setState({ user: null, isAuthenticated: false, accessToken: null, hasHydrated: true })
  localStorage.setItem('pf.signIn.config', JSON.stringify({ enabled: true, passwordLogin: false, accountUrl: 'https://auth.test/' }))
  server.use(http.get('/api/auth/oidc/config', () => HttpResponse.json({ enabled: true, passwordLogin: false, accountUrl: 'https://auth.test/' })))
})

describe('the login page with the login service', () => {
  it('goes there without a stop, and never shows a password field', async () => {
    await open('/login?next=/game/g1')
    await waitFor(() => expect(leaveFor).toHaveBeenCalledTimes(1))
    expect(Object.fromEntries(target().searchParams)).toMatchObject({ intent: 'login', next: '/game/g1', locale: 'en' })
    expect(leaveFor.mock.calls[0][1]).toBe(true)
    expect(screen.queryByTestId('login-password')).not.toBeInTheDocument()
  })

  it('waits with a button when it was there less than half a minute ago', async () => {
    await startSignIn({ intent: 'login' }, true)
    leaveFor.mockClear()
    await open('/login')
    await userEvent.click(await screen.findByTestId('sso-continue'))
    await waitFor(() => expect(leaveFor).toHaveBeenCalledTimes(1))
  })

  it('stays on the page after a failed sign-in and offers another try', async () => {
    await open('/login?authError=1&next=/game/g1')
    expect(await screen.findByRole('alert')).toHaveTextContent('You are not signed in yet')
    await settled()
    expect(leaveFor).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('sso-continue'))
    await waitFor(() => expect(target().searchParams.get('next')).toBe('/game/g1'))
  })

  it('does not sign anybody back in while a sign-out is under way', async () => {
    stopJumping()
    await open('/login')
    expect(await screen.findByTestId('sso-continue')).toBeInTheDocument()
    await settled()
    expect(leaveFor).not.toHaveBeenCalled()
  })

  it('offers a retry when nobody knows which sign-in there is', async () => {
    localStorage.clear()
    server.use(http.get('/api/auth/oidc/config', () => HttpResponse.error()))
    await open('/login')
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection')
    server.use(http.get('/api/auth/oidc/config', () => HttpResponse.json({ enabled: true, passwordLogin: false, accountUrl: 'https://auth.test/' })))
    await userEvent.click(screen.getByTestId('sso-retry'))
    await waitFor(() => expect(leaveFor).toHaveBeenCalled())
  })

  it('keeps the password form for a server from before the login service', async () => {
    localStorage.clear()
    server.use(http.get('/api/auth/oidc/config', () => new HttpResponse(null, { status: 404 })))
    await open('/login')
    expect(await screen.findByTestId('login-password')).toBeInTheDocument()
    expect(leaveFor).not.toHaveBeenCalled()
  })
})

describe('invitations', () => {
  beforeEach(() => server.use(http.get('/api/auth/invite/:token', () => HttpResponse.json({ email: 'nia@example.com', orgId: null, orgName: null, inviterName: 'Rui', gameName: 'Serra' }))))

  it('shows who invites to what before anybody signs in', async () => {
    await open('/register/abc')
    expect(await screen.findByRole('heading', { name: 'Rui invited you' })).toBeInTheDocument()
    expect(screen.getByText(/Serra/)).toBeInTheDocument()
    expect(screen.getByTestId('invite-preview')).toHaveTextContent('nia@example.com')
    expect(leaveFor).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('invite-accept'))
    await waitFor(() => expect(Object.fromEntries(target().searchParams)).toMatchObject({ intent: 'invite', inviteToken: 'abc' }))
    expect(target().searchParams.has('anotherAccount')).toBe(false)
  })

  it('asks for another account when the invitation was for another address, also inside a game', async () => {
    await open('/register/abc?authError=inviteAddress', { auth: playerAuth })
    expect(await screen.findByRole('alert')).toHaveTextContent('nia@example.com')
    await userEvent.click(screen.getByTestId('invite-accept'))
    await waitFor(() => expect(target().searchParams.get('anotherAccount')).toBe('true'))
  })

  it('says when an invitation is used up', async () => {
    server.use(http.get('/api/auth/invite/:token', () => HttpResponse.json({ message: 'x' }, { status: 400 })))
    await open('/register/abc')
    expect(await screen.findByRole('heading', { name: 'This invitation no longer works' })).toBeInTheDocument()
    expect(screen.queryByTestId('invite-accept')).not.toBeInTheDocument()
  })

  it('goes straight to the login service to create an organizer account', async () => {
    await open('/register')
    await waitFor(() => expect(target().searchParams.get('intent')).toBe('register_operator'))
  })
})

describe('saving a guest game to an account', () => {
  it('leaves from the account page with nothing of the game touched', async () => {
    const services = await open('/account', { auth: playerAuth, pending: [queued] })
    await userEvent.click(await screen.findByTestId('account-sso-continue'))
    await waitFor(() => expect(Object.fromEntries(target().searchParams)).toMatchObject({ intent: 'account', next: '/account' }))
    expect(screen.queryByTestId('account-password')).not.toBeInTheDocument()
    expect(services.client.session.current).toMatchObject({ kind: 'player', playerId: 'p1' })
    expect(await services.queue.list()).toHaveLength(1)
  })

  it('links the game by itself on return and keeps the player session, the queue and the device', async () => {
    const exchange = await comingBack({ intent: 'account', next: '/account', guest: 'p1' }, '/account')
    const linkBody = vi.fn()
    server.use(
      http.post('/api/player/account/link', async ({ request }) => { linkBody(await request.json()); return HttpResponse.json({ linked: true, email: 'ana@example.com', name: 'Ana', emailVerified: true }) }),
      http.get('/api/player/account', () => HttpResponse.json(linkBody.mock.calls.length ? { linked: true, email: 'ana@example.com', name: 'Ana', emailVerified: true } : { linked: false, email: null, name: null, emailVerified: false })),
    )
    const services = await open(`/auth/oidc-complete#handoff=${HANDOFF}`, { auth: playerAuth, pending: [queued] })
    expect(await screen.findByTestId('account-linked')).toHaveTextContent('ana@example.com')
    expect(at()).toBe('/account')
    expect(exchange).toHaveBeenCalledTimes(1)
    expect(linkBody).toHaveBeenCalledTimes(1)
    expect(linkBody).toHaveBeenCalledWith({ accountAccessToken: playerFixtures.accountToken, createAccount: false })
    expect(services.client.session.current).toMatchObject({ kind: 'player', playerId: 'p1', token: 'player-token' })
    expect(await services.queue.list()).toHaveLength(1)
    expect(services.account.session.current).toMatchObject({ kind: 'operator', email: 'ana@example.com' })
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
  })

  const alreadyPlaying = http.post('/api/player/account/link', () => HttpResponse.json({ status: 409, message: 'x', code: 'ACCOUNT_ALREADY_IN_GAME', errors: { teamId: 'team9', teamName: 'Owls', sameTeam: 'false' } }, { status: 409 }))

  it('asks before switching when the account already plays there', async () => {
    await comingBack({ intent: 'account', next: '/account', guest: 'p1' }, '/account')
    server.use(alreadyPlaying)
    const services = await open(`/auth/oidc-complete#handoff=${HANDOFF}`, { auth: playerAuth })
    expect(await screen.findByText('You already play this game')).toBeInTheDocument()
    expect(services.client.session.current).toMatchObject({ playerId: 'p1' })
  })

  it('never offers the switch while this phone still has something to send', async () => {
    await comingBack({ intent: 'account', next: '/account', guest: 'p1' }, '/account')
    server.use(alreadyPlaying)
    const services = await open(`/auth/oidc-complete#handoff=${HANDOFF}`, { auth: playerAuth, pending: [queued] })
    expect(await screen.findByRole('alert')).toHaveTextContent('You have 1 unsynced action.')
    expect(screen.queryByText('You already play this game')).not.toBeInTheDocument()
    expect(services.client.session.current).toMatchObject({ playerId: 'p1' })
    expect(await services.queue.list()).toHaveLength(1)
  })

  it('does not attach another guest who joined in the meantime', async () => {
    await comingBack({ intent: 'account', next: '/account', guest: 'somebody-else' }, '/account')
    const linked = vi.fn()
    server.use(http.post('/api/player/account/link', () => { linked(); return HttpResponse.json({ linked: true, email: 'x', name: 'x', emailVerified: true }) }))
    await open(`/auth/oidc-complete#handoff=${HANDOFF}`, { auth: playerAuth })
    expect(await screen.findByTestId('account-save')).toBeInTheDocument()
    await settled()
    expect(linked).not.toHaveBeenCalled()
  })

  it('brings a failed try back to the save page of the open game', async () => {
    await open('/join/account?authError=1&next=/account', { auth: playerAuth })
    expect(await screen.findByText(/You are not signed in yet/)).toBeInTheDocument()
    expect(at()).toBe('/account?authError=1')
  })
})

describe('coming back', () => {
  it('turns the cookie of an organizer into a session', async () => {
    server.use(http.post('/api/auth/refresh', () => HttpResponse.json({ accessToken: 'fresh', user: organizer })))
    await open('/auth/oidc-complete?next=/game/g1')
    await waitFor(() => expect(at()).toBe('/game/g1'))
    expect(useAuthStore.getState()).toMatchObject({ isAuthenticated: true, accessToken: 'fresh', user: { id: 'user-1' } })
  })

  it('does not follow an address to another site', async () => {
    server.use(http.post('/api/auth/refresh', () => HttpResponse.json({ accessToken: 'fresh', user: organizer })))
    await open('/auth/oidc-complete?next=//evil.test')
    await waitFor(() => expect(at()).toBe('/dashboard'))
  })

  it('refuses a code that this tab never asked for', async () => {
    const exchange = vi.fn()
    server.use(http.post('/api/auth/oidc/exchange', () => { exchange(); return HttpResponse.json({}) }))
    const services = await open('/auth/oidc-complete#handoff=planted')
    await waitFor(() => expect(at()).toBe('/login?authError=1'))
    expect(exchange).not.toHaveBeenCalled()
    expect(services.account.session.current.kind).toBe('none')
  })

  it('can repeat the last step when the connection drops', async () => {
    await comingBack({ intent: 'account', next: '/join' }, '/join')
    server.use(http.post('/api/auth/oidc/exchange', () => HttpResponse.error(), { once: true }))
    const services = await open(`/auth/oidc-complete#handoff=${HANDOFF}`)
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection')
    await userEvent.click(screen.getByTestId('sso-retry'))
    await waitFor(() => expect(at()).toBe('/join'))
    expect(services.account.session.current).toMatchObject({ kind: 'operator', userId: 'u-ana' })
  })
})

describe('an account from before', () => {
  it('is connected with its password, in the store the person is signed in to', async () => {
    const body = vi.fn()
    server.use(http.post('/api/account/link-legacy', async ({ request }) => {
      const sent = await request.json() as { password: string }
      body(sent)
      if (sent.password !== 'Secret123') return HttpResponse.json({ status: 400, message: 'x', code: 'INVALID_CREDENTIALS' }, { status: 400 })
      return HttpResponse.json({ accessToken: playerFixtures.accountToken, refreshToken: 'refresh-older', user: { ...ana, id: 'u-older' } })
    }))
    const services = await open('/connect-account?next=/game/g1', { account: accountAuth })
    expect(await screen.findByTestId('connect-email')).toHaveValue('ana@example.com')
    await userEvent.type(screen.getByTestId('connect-password'), 'wrong')
    await userEvent.click(screen.getByTestId('connect-submit'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
    await userEvent.clear(screen.getByTestId('connect-password'))
    await userEvent.type(screen.getByTestId('connect-password'), 'Secret123')
    await userEvent.click(screen.getByTestId('connect-submit'))
    await waitFor(() => expect(at()).toBe('/game/g1'))
    expect(body).toHaveBeenLastCalledWith({ email: 'ana@example.com', password: 'Secret123', organizer: false })
    expect(services.account.session.current).toMatchObject({ userId: 'u-older' })
  })

  it('can wait', async () => {
    await open('/connect-account?next=/game/g1', { account: accountAuth })
    await userEvent.click(await screen.findByTestId('connect-skip'))
    expect(at()).toBe('/game/g1')
  })
})

describe('the signed-out page', () => {
  it('warns a player whose sign-out never reached the server, and keeps the game', async () => {
    server.use(http.post('/api/auth/logout', () => HttpResponse.error()))
    const services = await open('/account', { auth: playerAuth, account: accountAuth })
    await userEvent.click(await screen.findByTestId('account-not-you'))
    expect(await screen.findByText(/We could not reach PointFinder/)).toBeInTheDocument()
    expect(services.account.session.current.kind).toBe('none')
    expect(services.client.session.current).toMatchObject({ kind: 'player', playerId: 'p1' })
  })

  it('signs nobody in by itself and offers a way back in', async () => {
    await open('/signed-out')
    expect(await screen.findByRole('heading', { name: 'You are signed out' })).toBeInTheDocument()
    await settled()
    expect(leaveFor).not.toHaveBeenCalled()
    await userEvent.click(screen.getByTestId('sign-in-again'))
    await waitFor(() => expect(leaveFor).toHaveBeenCalled())
  })

  it('leads a guest back to the game that never stopped', async () => {
    const services = await open('/signed-out', { auth: playerAuth })
    expect(await screen.findByTestId('back-to-game')).toHaveAttribute('href', '/map')
    expect(services.client.session.current.kind).toBe('player')
  })
})

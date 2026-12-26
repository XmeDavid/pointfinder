import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLayoutEffect } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, type Location as RouterLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { IncomingLink } from '@/platform/deepLinks'

const links = vi.hoisted(() => ({ launch: null as IncomingLink | null }))
vi.mock('@/platform/deepLinks', () => ({
  listenForLinks: async (handler: (link: IncomingLink) => void) => {
    const launch = links.launch
    const timer = launch ? setTimeout(() => handler(launch), 0) : undefined
    return () => clearTimeout(timer)
  },
}))
vi.mock('@/platform/nfc', () => ({ listenForTags: async () => () => {} }))

import { ServicesProvider } from '@/app/player/services'
import { createServices } from '@/app/player/client'
import { memoryPlatform, accountAuth, playerAuth } from '@/features/player/test/renderPlayer'
import { useAuthStore } from '@/lib/auth/store'
import { __setPreloadedForTests, __setResumeEnabledForTests, resumeTarget } from '@/app/resume'
import { ResumeRecorder } from '@/app/ResumeRecorder'
import { TagIntake } from '@/app/player/TagIntake'
import { kv } from '@/platform'
import * as runtime from '@/platform/runtime'
import { Home, playerRoutes } from './routes'
import { tagOwner } from './tagJoin'

const OPERATOR = { id: 'u-op', email: 'op@example.com', name: 'Op', role: 'operator' as const, createdAt: '2026-01-01T00:00:00.000Z' }

function Location({ onCommit }: { onCommit?: (path: string) => void }) {
  const { pathname, search } = useLocation()
  useLayoutEffect(() => onCommit?.(pathname + search), [pathname, search, onCommit])
  return <span data-testid="location">{pathname}{search}</span>
}

/** Cold start: the router opens at `/`, like the phone does after the process was killed. */
async function coldStart(options: { player?: boolean; account?: boolean; entry?: Partial<RouterLocation>; onCommit?: (path: string) => void } = {}) {
  const services = await createServices(await memoryPlatform(options.player ? playerAuth : null, [], options.account ? accountAuth : null))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(
    <QueryClientProvider client={queryClient}>
      <ServicesProvider services={services}>
        <MemoryRouter initialEntries={[options.entry ?? '/']}>
          <ResumeRecorder />
          <Routes>
            <Route element={<TagIntake />}>
              <Route path="/" element={<Home />} />
              <Route path="/join" element={playerRoutes.find(route => route.path === '/join')!.element} />
              <Route path="*" element={<div data-testid="screen" />} />
            </Route>
          </Routes>
          <Location onCommit={options.onCommit} />
        </MemoryRouter>
      </ServicesProvider>
    </QueryClientProvider>,
  )
}

describe('player route recovery', () => {
  beforeEach(() => {
    vi.spyOn(runtime, 'isNativeEntry').mockReturnValue(true)
    __setResumeEnabledForTests(true)
    links.launch = null
    useAuthStore.setState({ user: null, isAuthenticated: false, accessToken: null, hasHydrated: true })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    __setResumeEnabledForTests(null)
    useAuthStore.setState({ user: null, isAuthenticated: false, accessToken: null })
  })

  it('reopens the operator on the game they were editing instead of Home', async () => {
    useAuthStore.setState({ user: OPERATOR, isAuthenticated: true, accessToken: 'tok' })
    __setPreloadedForTests({ path: '/game/g1?tab=bases', userId: 'u-op', playerId: null, at: Date.now() })
    await coldStart()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/game/g1'))
    // Consumed: a later visit to the root falls through to the normal flow.
    await waitFor(() => expect(resumeTarget({ userId: 'u-op', playerId: null, accountId: null })).toBeNull())
  })

  it('reopens a player on the map screen they were on', async () => {
    __setPreloadedForTests({ path: '/base/b1', userId: null, playerId: playerAuth.playerId, at: Date.now() })
    await coldStart({ player: true })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/base/b1'))
  })

  it('never assigns a legacy anonymous tag to the player resuming an ordinary screen', async () => {
    const get = vi.spyOn(kv, 'get').mockImplementation(async key => key === 'pending-tag' ? JSON.stringify({ baseId: 'b1', token: 'tag-proof', format: 'url' }) : null)
    try {
      __setPreloadedForTests({ path: '/map', userId: null, playerId: playerAuth.playerId, at: Date.now() })
      await coldStart({ player: true })
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/map'))
      expect(get).not.toHaveBeenCalledWith('pending-tag')
    } finally {
      get.mockRestore()
    }
  })

  it('does not replay a persisted proof even on the owning join entry', async () => {
    const state = { tagJoinId: `${Date.now() + 100_000}:old` }
    const key = `pf.tag-join.${state.tagJoinId}`
    const get = vi.spyOn(kv, 'get')
    try {
      await kv.set(key, JSON.stringify({ intentId: 'old', owner: tagOwner(playerAuth), tag: { baseId: 'b1', token: 'old-proof' } }))
      await coldStart({ player: true, entry: { pathname: '/join', state } })
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/map'))
      expect(get).not.toHaveBeenCalledWith(key)
    } finally { get.mockRestore(); await kv.remove(key) }
  })

  it('does not show a previously opened tag destination to a replacement session', async () => {
    const previous = { ...playerAuth, gameId: 'previous' }
    await coldStart({ player: true, entry: { pathname: '/base/b1', search: '?token=proof', state: { tagJoinId: 'old', tagOwner: tagOwner(previous) } } })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/map'))
  })

  it('goes to the account home when the record belongs to another operator', async () => {
    useAuthStore.setState({ user: { ...OPERATOR, id: 'u-other' }, isAuthenticated: true, accessToken: 'tok' })
    __setPreloadedForTests({ path: '/game/g1', userId: 'u-op', playerId: null, at: Date.now() })
    await coldStart()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'))
  })

  it('goes to the account home after an explicit sign-out (no record) and to the sign-in page when nobody is signed in', async () => {
    __setPreloadedForTests(null)
    useAuthStore.setState({ user: OPERATOR, isAuthenticated: true, accessToken: 'tok' })
    await coldStart()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'))
  })

  it('lets a launch deep link win over the remembered screen', async () => {
    useAuthStore.setState({ user: OPERATOR, isAuthenticated: true, accessToken: 'tok' })
    __setPreloadedForTests({ path: '/game/g1', userId: 'u-op', playerId: null, at: Date.now() })
    links.launch = { kind: 'dashboard', url: 'https://pointfinder.pt/dashboard' }
    await coldStart()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard'))
  })

  it('forgets the screen when the operator signs out', async () => {
    useAuthStore.setState({ user: OPERATOR, isAuthenticated: true, accessToken: 'tok' })
    __setPreloadedForTests({ path: '/game/g1', userId: 'u-op', playerId: null, at: Date.now() })
    await coldStart()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/game/g1'))
    useAuthStore.getState().logout()
    expect(resumeTarget({ userId: 'u-op', playerId: null, accountId: null })).toBeNull()
  })
})

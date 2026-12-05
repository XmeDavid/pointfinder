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
import { Home, playerRoutes } from './routes'
import { bindTagJoin, joinIntent, startTagJoin, tagDestination, tagOwner } from './tagJoin'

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
    __setResumeEnabledForTests(true)
    links.launch = null
    useAuthStore.setState({ user: null, isAuthenticated: false, accessToken: null, hasHydrated: true })
  })
  afterEach(() => {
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

  it('reopens the owning join and acknowledges only its scan after the base commits', async () => {
    const tag = { baseId: 'b1', token: 'tag-proof', format: 'url' as const }
    const first = await startTagJoin(tag)
    await bindTagJoin(first, playerAuth)
    let atCommit: ReturnType<typeof joinIntent> | undefined
    let second: ReturnType<typeof startTagJoin> | undefined
    await coldStart({ player: true, entry: { pathname: '/join', state: first }, onCommit(path) {
      if (path !== tagDestination(tag)) return
      atCommit = joinIntent(first)
      second = startTagJoin(tag).then(async state => { await bindTagJoin(state, playerAuth); return state })
    } })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(tagDestination(tag)))
    expect((await atCommit)?.tag).toEqual(tag)
    await waitFor(async () => expect(await joinIntent(first)).toBeNull())
    expect((await joinIntent(await second ?? null))?.tag).toEqual(tag)
  })

  it.each(['playerId', 'teamId', 'gameId'] as const)('does not replay or consume a join bound to another %s', async field => {
    const state = await startTagJoin({ baseId: 'b1', token: 'proof', format: 'url' })
    const other = { ...playerAuth, [field]: 'elsewhere' }
    expect(await bindTagJoin(state, other)).toBe(true)
    expect(await bindTagJoin(state, playerAuth)).toBe(false)
    await coldStart({ player: true, entry: { pathname: '/join', state } })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/map'))
    expect((await joinIntent(state))?.owner).toBe(tagOwner(other))
  })

  it('accepts just one owner even if two windows submit copies of the same join entry', async () => {
    const state = await startTagJoin({ baseId: 'b1', token: 'proof', format: 'url' })
    const other = { ...playerAuth, playerId: 'other' }
    const results = await Promise.all([bindTagJoin(state, playerAuth), bindTagJoin({ ...state }, other)])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect((await joinIntent(state))?.owner).toBe(tagOwner(results[0] ? playerAuth : other))
  })

  it('does not show a previously opened tag destination to a replacement session on reload', async () => {
    const tag = { baseId: 'b1', token: 'proof', format: 'url' as const }
    const state = await startTagJoin(tag)
    const previous = { ...playerAuth, gameId: 'previous' }
    await bindTagJoin(state, previous)
    await coldStart({ player: true, entry: { pathname: '/base/b1', search: '?token=proof', state: { ...state, tagOwner: tagOwner(previous) } } })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/map'))
    expect((await joinIntent(state))?.owner).toBe(tagOwner(previous))
  })

  it('expires an abandoned scan instead of binding it on a later join', async () => {
    const state = await startTagJoin({ baseId: 'b1', token: 'proof', format: 'url' })
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 24 * 60 * 60_000)
    try {
      expect(await bindTagJoin(state, playerAuth)).toBe(false)
      expect(await joinIntent(state)).toBeNull()
    } finally { clock.mockRestore() }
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

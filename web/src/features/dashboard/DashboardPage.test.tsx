import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { accountAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import { useAuthStore } from '@/lib/auth/store'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { AppFrame } from '@/components/layout/AppFrame'
import { DashboardPage } from './DashboardPage'

const Dashboard = () => <AppFrame><DashboardPage /></AppFrame>

/**
 * The unified home serves three people: a visitor with no session, a player
 * mid-game, and an operator. Each must land on something useful without the
 * others' data leaking in.
 */
describe('DashboardPage', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null, isAuthenticated: false, accessToken: null, hasHydrated: true })
    useWorkspaceContext.setState({ active: { type: 'personal' } })
  })
  afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false, accessToken: null }))

  it('welcomes a visitor with discovery and a way to join, without an organize entry', async () => {
    await renderPlayer(<Dashboard />, { auth: null, route: '/dashboard' })
    expect(await screen.findByTestId('user-experience')).toBeInTheDocument()
    expect(screen.getAllByRole('navigation', { name: 'Main navigation' }).length).toBeGreaterThan(0)
    expect(screen.queryAllByRole('link', { name: /Organize/ })).toHaveLength(0)
    expect(screen.getByText('Join with a code')).toBeInTheDocument()
  })

  it('shows a player their current game and a way back to the map', async () => {
    await renderPlayer(<Dashboard />, { route: '/dashboard' })
    expect(await screen.findByText('Serra da Estrela')).toBeInTheDocument()
    expect(screen.getByText('Continue playing')).toBeInTheDocument()
  })

  it('lists a signed-in account\'s published games from Explore, offline-safe', async () => {
    await renderPlayer(<Dashboard />, { auth: null, route: '/dashboard', account: accountAuth })
    expect((await screen.findAllByText('Coastal trail')).length).toBeGreaterThan(0)
  })

  it('lets a signed-in account report a listing to the admins (OW-06)', async () => {
    const reports: Array<{ gameId: string; body: unknown }> = []
    server.use(http.post('/api/explore/games/:gameId/report', async ({ params, request }) => {
      reports.push({ gameId: String(params.gameId), body: await request.json() })
      return new HttpResponse(null, { status: 204 })
    }))
    await renderPlayer(<Dashboard />, { auth: null, route: '/dashboard', account: accountAuth })
    await userEvent.click((await screen.findAllByText('Coastal trail'))[0])
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByTestId('discovery-report'))
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Misleading or not a real game' }))
    await userEvent.type(within(dialog).getByLabelText('Details (optional)'), 'No such trail')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send report' }))
    expect(await within(dialog).findByRole('status')).toHaveTextContent('Thanks. An administrator will review this listing.')
    expect(reports).toEqual([{ gameId: expect.any(String), body: { reason: 'misleading', details: 'No such trail' } }])
  })

  it('shows the explore error state with a retry when the listing fails', async () => {
    server.use(http.get('/api/explore/games', () => HttpResponse.json({ message: 'down' }, { status: 500 })))
    await renderPlayer(<Dashboard />, { auth: null, route: '/dashboard', account: accountAuth })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Retry|Try again/ })).toBeInTheDocument()
  })

  it('says the games cannot load when the library opens offline', async () => {
    useAuthStore.setState({ user: { id: 'user-1', email: 'op@example.com', name: 'Op', role: 'operator', createdAt: '2026-01-01T00:00:00Z' }, isAuthenticated: true, accessToken: 'tok', hasHydrated: true })
    onlineManager.setOnline(false)
    try {
      await renderPlayer(<Dashboard />, { auth: null, route: '/dashboard?view=organize' })
      expect(await screen.findByText('Could not load your games')).toBeInTheDocument()
    } finally {
      onlineManager.setOnline(true)
    }
  })

  it('gives an operator the Organize view with their games and a create button', async () => {
    useAuthStore.setState({ user: { id: 'user-1', email: 'op@example.com', name: 'Op', role: 'operator', createdAt: '2026-01-01T00:00:00Z' }, isAuthenticated: true, accessToken: 'tok', hasHydrated: true })
    await renderPlayer(<Dashboard />, { auth: null, route: '/dashboard?view=organize' })
    expect(await screen.findByTestId('create-game-btn')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Test Game 1')).toBeInTheDocument())
    expect(screen.getAllByRole('link', { name: /Organize/ }).length).toBeGreaterThan(0)
  })

  it('hides Organize from a participant account', async () => {
    useAuthStore.setState({ user: { id: 'user-2', email: 'ana@example.com', name: 'Ana', role: 'participant', createdAt: '2026-01-01T00:00:00Z' }, isAuthenticated: true, accessToken: 'tok', hasHydrated: true })
    await renderPlayer(<Dashboard />, { auth: null, route: '/dashboard', account: accountAuth })
    await screen.findByTestId('user-experience')
    expect(screen.queryAllByRole('link', { name: /Organize/ })).toHaveLength(0)
  })
})

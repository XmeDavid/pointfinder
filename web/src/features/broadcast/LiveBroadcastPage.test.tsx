import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { LiveBroadcastPage } from './LiveBroadcastPage'
import { LiveEntryPage } from './LiveEntryPage'

const socket = vi.hoisted(() => ({ error: null as string | null }))
vi.mock('@/hooks/useBroadcastWebSocket', () => ({ useBroadcastWebSocket: () => socket.error }))
vi.mock('./components/BroadcastMap', () => ({ BroadcastMap: () => <div data-testid="map" /> }))

const teams = [{ id: 't1', name: 'Otters', color: '#0ea5e9' }, { id: 't2', name: 'Owls', color: '#8b5cf6' }, { id: 't3', name: 'Foxes', color: '#f97316' }]
const score = (index: number, points: number) => ({ teamId: teams[index].id, teamName: teams[index].name, color: teams[index].color, points, completedChallenges: 0 })
const game = {
  gameId: 'g', gameName: 'Harbour hunt', gameStatus: 'live', tileSource: 'osm', teams, locations: [],
  bases: [{ id: 'b1', name: 'Old crane', lat: 40, lng: -8 }, { id: 'b2', name: 'Lighthouse', lat: 40.1, lng: -8 }],
  leaderboard: [score(0, 50), score(1, 80), score(2, 50)],
  progress: [{ baseId: 'b1', teamId: 't2', status: 'completed' }, { baseId: 'b1', teamId: 't1', status: 'checked_in' }],
}
let answer: () => Response

function mount(path = '/live/ABC234') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/live" element={<LiveEntryPage />} />
          <Route path="/live/:code" element={<LiveBroadcastPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  socket.error = null
  answer = () => HttpResponse.json(game)
  server.use(http.get('/api/broadcast/:code', () => answer()))
})
afterEach(() => vi.useRealTimers())

describe('LiveBroadcastPage', () => {
  it('shows the standings with shared places, and the bases by name', async () => {
    mount()
    expect(await screen.findByRole('heading', { name: 'Harbour hunt' })).toBeInTheDocument()
    const rows = within(screen.getAllByRole('list')[0]).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^1Owls1 of 2 bases80/), expect.stringMatching(/^2Otters0 of 2 bases50/), expect.stringMatching(/^2Foxes0 of 2 bases50/),
    ])
    expect(screen.getByText('Old crane')).toBeInTheDocument()
    expect(screen.getByLabelText('1 of 3 teams done')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Live')
  })

  it('says when it is reconnecting and keeps the last picture', async () => {
    socket.error = 'gone'
    mount()
    expect(await screen.findByText('Reconnecting')).toBeInTheDocument()
    expect(screen.getByText('Owls')).toBeInTheDocument()
  })

  it('waits calmly before the start and opens the game by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    answer = () => HttpResponse.json({ ...game, gameStatus: 'setup' })
    mount()
    expect(await screen.findByText('Starting soon')).toBeInTheDocument()
    expect(screen.getByText('Foxes')).toBeInTheDocument()
    expect(screen.queryByTestId('map')).not.toBeInTheDocument()
    answer = () => HttpResponse.json(game)
    await vi.advanceTimersByTimeAsync(15_100)
    expect(await screen.findByTestId('map')).toBeInTheDocument()
  })

  it('names the winner at the end, or everyone who shares first place', async () => {
    answer = () => HttpResponse.json({ ...game, gameStatus: 'ended', leaderboard: [score(0, 80), score(1, 80), score(2, 50)] })
    mount()
    expect(await screen.findByRole('heading', { name: 'Otters and Owls' })).toBeInTheDocument()
    expect(screen.getByText('Shared first place')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Final standings' })).toBeInTheDocument()
  })

  it('keeps an unknown code in the field so it can be fixed', async () => {
    answer = () => HttpResponse.json({ message: 'no' }, { status: 404 })
    mount('/live/abc239')
    expect(await screen.findByRole('alert')).toHaveTextContent('Live code not found')
    expect(screen.getByLabelText('Live code')).toHaveValue('ABC239')
    expect(screen.getByRole('button', { name: 'Watch' })).toBeDisabled()
    answer = () => HttpResponse.json(game)
    await userEvent.type(screen.getByLabelText('Live code'), '{Backspace}4')
    await userEvent.click(screen.getByRole('button', { name: 'Watch' }))
    expect(await screen.findByRole('heading', { name: 'Harbour hunt' })).toBeInTheDocument()
  })

  it('does not blame the code when there is no connection', async () => {
    answer = () => HttpResponse.error()
    mount()
    await waitFor(() => expect(screen.getByText('No connection')).toBeInTheDocument())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('LiveEntryPage', () => {
  it('opens the big screen for a typed code', async () => {
    mount('/live')
    await userEvent.type(screen.getByLabelText('Live code'), 'abc234')
    await userEvent.click(screen.getByRole('button', { name: 'Watch' }))
    expect(await screen.findByRole('heading', { name: 'Harbour hunt' })).toBeInTheDocument()
  })
})

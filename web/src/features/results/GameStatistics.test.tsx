import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { server } from '@/test/msw/server'
import GameStatistics from './GameStatistics'

function renderStatistics() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><GameStatistics gameId="game-1" /></QueryClientProvider>)
}

it('does not present an average duration for a game with no activity', async () => {
  server.use(...['bases', 'challenges', 'teams', 'submissions', 'monitoring/progress'].map(path =>
    http.get(`/api/games/game-1/${path}`, () => HttpResponse.json([])),
  ))
  renderStatistics()
  expect(await screen.findByText('No statistics yet')).toBeInTheDocument()
  expect(screen.queryByText('47 min avg')).not.toBeInTheDocument()
  expect(screen.queryByText('Average Time')).not.toBeInTheDocument()
})

it('counts check-ins without submissions and excludes submissions without check-ins', async () => {
  server.use(http.get('/api/games/game-1/monitoring/progress', () => HttpResponse.json([
    { teamId: 'team-1', baseId: 'base-2', status: 'checked_in', checkedInAt: '2026-01-01T12:00:00Z' },
    { teamId: 'team-2', baseId: 'base-1', status: 'completed', checkedInAt: null },
  ])))
  renderStatistics()
  const onlyCheckIns = (await screen.findByText('Base Beta')).parentElement!
  expect(await within(onlyCheckIns).findByText('50%')).toBeInTheDocument()
  const onlySubmissions = screen.getByText('Base Alpha').parentElement!
  expect(within(onlySubmissions).getByText('0%')).toBeInTheDocument()
})

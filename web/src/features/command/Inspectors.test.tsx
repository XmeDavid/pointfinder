import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { createMockBase } from '@/test/factories/base'
import { createMockChallenge } from '@/test/factories/challenge'
import { createMockGame } from '@/test/factories/game'
import { createMockSubmission } from '@/test/factories/submission'
import { createMockTeam } from '@/test/factories/team'
import { useWorkspaceStore } from '@/stores/workspace'
import type { TeamBaseProgress } from '@/types'
import { BaseInspector } from './BaseInspector'
import { NeedsYou } from './NeedsYou'
import { TeamInspector } from './TeamInspector'

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const sent = vi.fn()

function show(node: React.ReactElement) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>)
}

beforeEach(() => {
  sent.mockClear()
  useWorkspaceStore.getState().reset()
  const progress: TeamBaseProgress[] = [
    { teamId: 'fox', baseId: 'mill', status: 'submitted', checkedInAt: ago(5), checkInMethod: 'LOCATION', verification: 'CLAIMED', teamPositionsSnapshot: [{ playerId: 'p1', displayName: 'Ana', distanceM: 12.4 }] } as TeamBaseProgress,
    { teamId: 'fox', baseId: 'well', status: 'completed', checkedInAt: ago(30) },
    { teamId: 'owl', baseId: 'mill', status: 'checked_in', checkedInAt: ago(40) },
  ]
  const answer = createMockSubmission({ id: 'answer', teamId: 'fox', baseId: 'mill', status: 'pending', submittedAt: ago(4) })
  server.use(
    http.get('/api/games/:gameId', () => HttpResponse.json(createMockGame({ id: 'game-1', status: 'live' }))),
    http.get('/api/games/:gameId/teams', () => HttpResponse.json([createMockTeam({ id: 'fox', name: 'Foxes' }), createMockTeam({ id: 'owl', name: 'Owls' })])),
    http.get('/api/games/:gameId/bases', () => HttpResponse.json([
      createMockBase({ id: 'mill', name: 'Old mill' }), createMockBase({ id: 'well', name: 'Well' }),
      createMockBase({ id: 'cave', name: 'Cave', hidden: true }), createMockBase({ id: 'oak', name: 'Oak' }), createMockBase({ id: 'pond', name: 'Pond' }), createMockBase({ id: 'gate', name: 'Gate' }),
    ])),
    http.get('/api/games/:gameId/challenges', () => HttpResponse.json([createMockChallenge({ id: 'riddle', title: 'Riddle' })])),
    http.get('/api/games/:gameId/submissions', () => HttpResponse.json([answer])),
    http.get('/api/games/:gameId/monitoring/progress', () => HttpResponse.json(progress)),
    http.get('/api/games/:gameId/monitoring/locations', () => HttpResponse.json([])),
    http.get('/api/games/:gameId/monitoring/dashboard', () => HttpResponse.json({ totalTeams: 2, totalBases: 6, totalChallenges: 1, totalSubmissions: 1, pendingSubmissions: 1, completedSubmissions: 1 })),
    http.get('/api/games/:gameId/uploads/attention', () => HttpResponse.json([])),
    http.post('/api/games/:gameId/teams/:teamId/check-in/:baseId', ({ params }) => {
      sent(params.teamId, params.baseId)
      return HttpResponse.json({}, { status: 201 })
    }),
  )
})

describe('TeamInspector', () => {
  beforeEach(() => useWorkspaceStore.getState().inspectTeam('fox'))

  it('shows the reached bases in order, then only the next few', async () => {
    show(<TeamInspector gameId="game-1" />)
    const trail = await screen.findByRole('list', { name: 'Bases' })
    await waitFor(() => expect(within(trail).getByText(/Answer sent/)).toBeInTheDocument())
    expect([...trail.children].map((stop) => stop.textContent)).toEqual([
      expect.stringContaining('Well'), expect.stringContaining('Old mill'), expect.stringContaining('Cave'), expect.stringContaining('Oak'), expect.stringContaining('Pond'),
    ])
    await userEvent.click(screen.getByRole('button', { name: '1 more base' }))
    expect(within(trail).getByText('Gate')).toBeInTheDocument()
  })

  it('keeps the proof of a claimed check-in and opens its waiting answer', async () => {
    show(<TeamInspector gameId="game-1" />)
    expect(await screen.findByTestId('proof-teammate-p1')).toHaveTextContent('Ana12 m')
    await userEvent.click(await screen.findByRole('button', { name: 'Review answer' }))
    expect(useWorkspaceStore.getState()).toMatchObject({ mode: 'review', selectedSubmissionId: 'answer' })
  })

  it('confirms a rescue only after the server accepted it', async () => {
    show(<TeamInspector gameId="game-1" />)
    await userEvent.click(await screen.findByTestId('action-checkin'))
    expect(screen.getByTestId('checkin-confirm')).toBeDisabled()
    await userEvent.selectOptions(screen.getByTestId('checkin-base-select'), await screen.findByRole('option', { name: 'Oak' }))
    await userEvent.click(screen.getByTestId('checkin-confirm'))
    expect(await screen.findByTestId('rescue-feedback')).toBeInTheDocument()
    expect(sent).toHaveBeenCalledExactlyOnceWith('fox', 'oak')
  })

  it('says so when a rescue fails', async () => {
    server.use(http.post('/api/games/:gameId/teams/:teamId/check-in/:baseId', () => HttpResponse.json({}, { status: 400 })))
    show(<TeamInspector gameId="game-1" />)
    await userEvent.click(await screen.findByTestId('action-checkin'))
    await userEvent.selectOptions(screen.getByTestId('checkin-base-select'), await screen.findByRole('option', { name: 'Oak' }))
    await userEvent.click(screen.getByTestId('checkin-confirm'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByTestId('rescue-feedback')).not.toBeInTheDocument()
  })
})

describe('BaseInspector', () => {
  it('leads from a base to its waiting answer and to a team', async () => {
    useWorkspaceStore.getState().inspectBase('mill')
    show(<BaseInspector gameId="game-1" />)
    expect(await screen.findByText('0 of 2 teams done · 1 answer waiting')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('base-inspector-review'))
    expect(useWorkspaceStore.getState()).toMatchObject({ mode: 'review', selectedSubmissionId: 'answer' })
    act(() => useWorkspaceStore.getState().inspectBase('mill'))
    await userEvent.click(await screen.findByRole('button', { name: /Owls/ }))
    expect(useWorkspaceStore.getState().inspectedTeamId).toBe('owl')
  })
})

describe('NeedsYou', () => {
  it('lists answers first, then the team that has been at a base too long', async () => {
    show(<NeedsYou gameId="game-1" />)
    const owls = await screen.findByTestId('needs-you-owl')
    await waitFor(() => expect(owls).toHaveTextContent('40 min at Old mill, no answer yet'))
    expect(screen.queryByTestId('needs-you-fox')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTestId('needs-you-review'))
    expect(useWorkspaceStore.getState().mode).toBe('review')
  })
})

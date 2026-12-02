import { describe, it, expect, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { readBlobText } from '@/test/readBlobText'
import { exportFile } from '@/lib/exportFile'
import i18n from '@/i18n'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import ResultsOverlay from './ResultsOverlay'

vi.mock('@/lib/exportFile', () => ({ exportFile: vi.fn() }))

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

describe('ResultsOverlay', () => {
  it('exports tied scores as 1, 1, 3 in the standings CSV', async () => {
    server.use(http.get('/api/games/:gameId/monitoring/leaderboard', () => HttpResponse.json([
      { teamId: 'three', teamName: '=HYPERLINK(...)', points: -5, completedChallenges: 1 },
      { teamId: 'one', teamName: 'First team', points: 10, completedChallenges: 2 },
      { teamId: 'two', teamName: 'Second team', points: 10, completedChallenges: 1 },
    ])))
    render(<ResultsOverlay gameId="tie" />, { wrapper: createWrapper() })
    await screen.findByText('First team')
    await userEvent.click(screen.getByTestId('export-csv'))
    expect(exportFile).toHaveBeenCalledWith(expect.any(Blob), 'standings.csv')
    const [blob] = vi.mocked(exportFile).mock.lastCall!
    const text = await readBlobText(blob)
    expect(text.split('\n')).toEqual([
      '"Provisional rank","Team","Score","Completed Challenges"',
      '1,"First team",10,2', '1,"Second team",10,1', `3,"'=HYPERLINK(...)",-5,1`,
    ])
  })

  it('exports detailed results with literal team and challenge names and numeric points', async () => {
    server.use(http.get('/api/games/:gameId/monitoring/results-export', () => HttpResponse.json({
      gameName: 'Test Game',
      challenges: [{ id: 'quiz', title: '@Quiz, "round 1"', maxPoints: 10 }],
      teams: [{ teamId: 'one', teamName: '=HYPERLINK(...)', color: '#ef4444', totalPoints: -5, challengePoints: { quiz: -5 } }],
    })))
    render(<ResultsOverlay gameId="detailed" />, { wrapper: createWrapper() })
    const button = screen.getByTestId('export-detailed')
    await waitFor(() => expect(button).toBeEnabled())
    await userEvent.click(button)

    expect(exportFile).toHaveBeenCalledWith(expect.any(Blob), 'detailed-results.csv')
    const [blob] = vi.mocked(exportFile).mock.lastCall!
    expect(await readBlobText(blob)).toBe([
      `"Team","'@Quiz, ""round 1""","Total Points"`,
      `"'=HYPERLINK(...)",-5,-5`,
      '"Max Points",10,10',
      '',
    ].join('\n'))
  })

  it.each([
    ['pt', 'Pontuação', 'Equipas com check-in'],
    ['de', 'Punktzahl', 'Eingecheckte Teams'],
  ])('shows standings and check-in labels in %s', async (language, score, checkedIn) => {
    const previous = i18n.language
    await i18n.changeLanguage(language)
    try {
      render(<ResultsOverlay gameId="game-1" />, { wrapper: createWrapper() })
      expect(await screen.findByText(score)).toBeInTheDocument()
      await userEvent.click(screen.getByTestId('tab-statistics'))
      expect(await screen.findByText(checkedIn)).toBeInTheDocument()
    } finally {
      await i18n.changeLanguage(previous)
    }
  })

  it('renders all three tabs', async () => {
    render(createElement(ResultsOverlay, { gameId: 'game-1' }), {
      wrapper: createWrapper(),
    })

    expect(screen.getByTestId('tab-standings')).toBeInTheDocument()
    expect(screen.getByTestId('tab-breakdown')).toBeInTheDocument()
    expect(screen.getByTestId('tab-statistics')).toBeInTheDocument()
  })

  it('renders export buttons', async () => {
    render(createElement(ResultsOverlay, { gameId: 'game-1' }), {
      wrapper: createWrapper(),
    })

    expect(screen.getByTestId('export-csv')).toBeInTheDocument()
    expect(screen.getByTestId('export-detailed')).toBeInTheDocument()
    expect(screen.getByTestId('export-audit')).toBeInTheDocument()
  })

  it('shows standings tab content by default', async () => {
    render(createElement(ResultsOverlay, { gameId: 'game-1' }), {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('standings')).toBeInTheDocument()
    })
  })

  it('switches to breakdown tab on click', async () => {
    const user = userEvent.setup()

    render(createElement(ResultsOverlay, { gameId: 'game-1' }), {
      wrapper: createWrapper(),
    })

    await user.click(screen.getByTestId('tab-breakdown'))

    await waitFor(() => {
      expect(screen.getByTestId('team-breakdown')).toBeInTheDocument()
    })
  })

  it('switches to statistics tab on click', async () => {
    const user = userEvent.setup()

    render(createElement(ResultsOverlay, { gameId: 'game-1' }), {
      wrapper: createWrapper(),
    })

    await user.click(screen.getByTestId('tab-statistics'))

    await waitFor(() => {
      expect(screen.getByTestId('game-statistics')).toBeInTheDocument()
    })
  })

  it('highlights active tab', async () => {
    render(createElement(ResultsOverlay, { gameId: 'game-1' }), {
      wrapper: createWrapper(),
    })

    const standingsTab = screen.getByTestId('tab-standings')
    const breakdownTab = screen.getByTestId('tab-breakdown')

    // Standings is active by default
    expect(standingsTab).toHaveAttribute('aria-selected', 'true')
    expect(breakdownTab).toHaveAttribute('aria-selected', 'false')
  })
})

describe('ResultsOverlay inside Monitor (OW-32)', () => {
  it('returns to Monitor and keeps every export', async () => {
    const { useWorkspaceStore } = await import('@/stores/workspace')
    useWorkspaceStore.getState().setMode('results')
    render(createElement(ResultsOverlay, { gameId: 'game-1' }), { wrapper: createWrapper() })
    expect(screen.getByTestId('export-csv')).toHaveTextContent('Export CSV')
    expect(screen.getByTestId('export-audit')).toHaveTextContent('Audit Log')
    await userEvent.click(screen.getByRole('button', { name: 'Back to Monitor' }))
    expect(useWorkspaceStore.getState().mode).toBe('command')
    useWorkspaceStore.getState().reset()
  })
})

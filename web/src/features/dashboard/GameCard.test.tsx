import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { createMockGame } from '@/test/factories/game'
import type { GameListSummary } from '@/types'
import { EndedGameRow, LiveGameCard, SetupGameCard } from './GameCard'

const summary = (over: Partial<GameListSummary> = {}): GameListSummary => ({
  baseCount: 2, challengeCount: 3, teamCount: 4, unlinkedTagCount: 0, pendingReviewCount: 0,
  basePositions: [{ lat: 40.1, lng: -8.9 }, { lat: 40.2, lng: -8.8 }], ...over,
})
const show = (ui: ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('game cards', () => {
  it('opens the game from one link named after it', () => {
    show(<SetupGameCard game={createMockGame({ id: 'g1', name: 'Harbour trail' })} />)
    expect(screen.getByRole('link', { name: 'Harbour trail' })).toHaveAttribute('href', '/game/g1')
  })

  it('says how many answers wait in a live game', () => {
    show(<LiveGameCard game={createMockGame({ id: 'g1', status: 'live', summary: summary({ pendingReviewCount: 3 }) })} />)
    expect(screen.getByText('Live now')).toBeInTheDocument()
    expect(screen.getByTestId('waiting-g1')).toHaveTextContent('answers waiting')
    expect(screen.getByText('2 bases')).toBeInTheDocument()
    expect(screen.getByText('4 teams')).toBeInTheDocument()
    expect(screen.getByTestId('game-trail')).toHaveAttribute('data-pins', '2')
  })

  it('lists what a game in setup still misses, and says when nothing does', () => {
    show(<SetupGameCard game={createMockGame({ id: 'g1', summary: summary({ teamCount: 0, unlinkedTagCount: 2 }) })} />)
    const todo = within(screen.getByTestId('todo-g1'))
    expect(todo.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Link 2 tags', 'Add teams'])
    show(<SetupGameCard game={createMockGame({ id: 'g2', summary: summary() })} />)
    expect(screen.getByTestId('todo-g2')).toHaveTextContent('Ready for the last check')
  })

  it('stays useful with a server that sends no summary', () => {
    show(
      <>
        <LiveGameCard game={createMockGame({ id: 'live', name: 'Old live', status: 'live' })} />
        <SetupGameCard game={createMockGame({ id: 'setup', name: 'Old setup', description: 'A fun game' })} />
        <EndedGameRow game={createMockGame({ id: 'ended', name: 'Old ended', status: 'ended' })} />
      </>,
    )
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Old live', 'Old setup', 'Old ended'])
    expect(screen.getByText('A fun game')).toBeInTheDocument()
    expect(screen.queryByTestId('game-trail')).not.toBeInTheDocument()
    expect(screen.queryByText('No answers waiting')).not.toBeInTheDocument()
    expect(screen.queryByTestId('todo-setup')).not.toBeInTheDocument()
  })

  it('badges a practice game', () => {
    show(<SetupGameCard game={{ ...createMockGame({ id: 'p1' }), tutorialScenario: 'exploration' }} />)
    expect(screen.getByTestId('practice-badge-p1')).toHaveTextContent('Practice')
  })
})

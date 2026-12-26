import { describe, expect, it } from 'vitest'
import i18n from '@/i18n'
import { createMockGame } from '@/test/factories/game'
import type { GameListSummary } from '@/types'
import { gameWhen, groupGames } from './gameFacts'
import { whatNeedsMe } from './libraryPrompt'

const now = new Date('2026-06-10T12:00:00')
const waiting = (pendingReviewCount: number) => ({ baseCount: 1, challengeCount: 1, teamCount: 1, unlinkedTagCount: 0, basePositions: [], pendingReviewCount }) satisfies GameListSummary

describe('gameWhen', () => {
  const when = (game: Parameters<typeof gameWhen>[0]) => gameWhen(game, i18n.t, 'en', now)
  it('names the moment that matters in each state', () => {
    expect(when({ status: 'live', startDate: '2026-06-09T09:00:00', endDate: '2026-06-12T09:00:00' })).toBe('Ends Jun 12')
    // Running past its planned end: only the start is still true.
    expect(when({ status: 'live', startDate: '2026-06-09T09:00:00', endDate: '2026-06-10T09:00:00' })).toBe('Since Jun 9')
    expect(when({ status: 'setup', startDate: '2026-07-01T09:00:00', endDate: null })).toBe('Planned for Jul 1')
    expect(when({ status: 'ended', startDate: '2025-05-01T09:00:00', endDate: '2025-05-02T09:00:00' })).toBe('May 2, 2025')
    // Ended early: the planned end has not happened.
    expect(when({ status: 'ended', startDate: '2026-06-09T09:00:00', endDate: '2026-06-12T09:00:00' })).toBe('Jun 9')
    expect(when({ status: 'setup', startDate: null, endDate: null })).toBeNull()
  })
})

describe('the library order', () => {
  const games = [
    createMockGame({ id: 'old', status: 'ended', startDate: '2025-01-01T00:00:00Z' }),
    createMockGame({ id: 'quiet', status: 'live', summary: waiting(0) }),
    createMockGame({ id: 'draft', status: 'setup' }),
    createMockGame({ id: 'busy', status: 'live', summary: waiting(3) }),
    createMockGame({ id: 'recent', status: 'ended', startDate: '2026-01-01T00:00:00Z' }),
  ]
  it('puts the live game with the most answers waiting first', () => {
    const { live, setup, ended } = groupGames(games)
    expect([live, setup, ended].map((group) => group.map((game) => game.id))).toEqual([['busy', 'quiet'], ['draft'], ['recent', 'old']])
  })
  it('says the most urgent thing in one sentence', () => {
    expect(whatNeedsMe(games, i18n.t)).toBe('3 answers are waiting for you.')
    expect(whatNeedsMe(games.slice(0, 3), i18n.t)).toBe('1 game is live. Nothing needs you right now.')
    // An older server sends no counts, so the sentence must not promise that nothing waits.
    expect(whatNeedsMe([createMockGame({ id: 'unknown', status: 'live' })], i18n.t)).toBe('1 game is live.')
    expect(whatNeedsMe([games[2]], i18n.t)).toBe('1 game is still in setup.')
    expect(whatNeedsMe([games[0]], i18n.t)).toBe('Nothing needs you right now.')
  })
})

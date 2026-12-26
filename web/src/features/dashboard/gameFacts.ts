import type { TFunction } from 'i18next'
import type { Game, GameListSummary } from '@/types'

/** "14:30" today, "3 Jun" this year, "3 Jun 2024" before that. */
export function shortWhen(iso: string, language: string, now = new Date()): string {
  const date = new Date(iso)
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString(language, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  })
}

/** The one moment that matters for a game in its state; null when the organizer gave none. */
export function gameWhen(game: Pick<Game, 'status' | 'startDate' | 'endDate'>, t: TFunction, language: string, now = new Date()): string | null {
  const { status, startDate, endDate } = game
  if (status === 'live') {
    if (endDate && new Date(endDate) > now) return t('dashboard.endsAt', { when: shortWhen(endDate, language, now) })
    return startDate && new Date(startDate) <= now ? t('dashboard.liveSince', { when: shortWhen(startDate, language, now) }) : null
  }
  if (status === 'setup') return startDate ? t('dashboard.plannedFor', { when: shortWhen(startDate, language, now) }) : null
  // A planned end can lie ahead when a game was ended early.
  const last = endDate && new Date(endDate) <= now ? endDate : startDate
  return last ? shortWhen(last, language, now) : null
}

/** What a game in setup still misses, from plain counts. The full check runs inside the game. */
export function setupTodo(summary: GameListSummary, t: TFunction): string[] {
  return [
    !summary.baseCount && t('dashboard.todo.bases'),
    !summary.challengeCount && t('dashboard.todo.challenges'),
    !!summary.unlinkedTagCount && t('dashboard.todo.tags', { count: summary.unlinkedTagCount }),
    !summary.teamCount && t('dashboard.todo.teams'),
  ].filter((item): item is string => !!item)
}

const startOf = (game: Game) => (game.startDate ? new Date(game.startDate).getTime() : 0)

/** Live first with the most answers waiting on top, then games in setup as the server sent them, then finished ones, newest first. */
export function groupGames(games: Game[]) {
  return {
    live: games.filter((g) => g.status === 'live').sort((a, b) => (b.summary?.pendingReviewCount ?? 0) - (a.summary?.pendingReviewCount ?? 0)),
    // A status this version does not know still has to be reachable.
    setup: games.filter((g) => g.status !== 'live' && g.status !== 'ended'),
    ended: games.filter((g) => g.status === 'ended').sort((a, b) => startOf(b) - startOf(a)),
  }
}

import type { TFunction } from 'i18next'
import type { Game } from '@/types'

/** One sentence about what needs the organizer now: answers first, then running games, then unfinished ones. */
export function whatNeedsMe(games: Game[], t: TFunction): string {
  const live = games.filter((g) => g.status === 'live')
  const waiting = live.reduce((sum, g) => sum + (g.summary?.pendingReviewCount ?? 0), 0)
  const setup = games.filter((g) => g.status === 'setup').length
  if (waiting) return t('dashboard.need.answers', { count: waiting })
  // An older server does not say what waits, so do not claim that nothing does.
  if (live.some((g) => !g.summary)) return t('dashboard.need.running', { count: live.length })
  if (live.length) return t('dashboard.need.live', { count: live.length })
  if (setup) return t('dashboard.need.setup', { count: setup })
  return t('dashboard.need.nothing')
}

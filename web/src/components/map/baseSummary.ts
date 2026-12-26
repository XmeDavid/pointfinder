import type { TeamBaseProgress } from '@/types'
import type { BasePinState } from './basePinState'

export interface BaseSummary { started: number; done: number; waiting: number }

const none: BaseSummary = { started: 0, done: 0, waiting: 0 }

/** How far the teams together are at each base. Bases nobody reached are absent. */
export function summarizeBases(progress: TeamBaseProgress[]): Map<string, BaseSummary> {
  const byBase = new Map<string, BaseSummary>()
  for (const { baseId, status } of progress) {
    if (status === 'not_visited') continue
    const sum = byBase.get(baseId) ?? none
    byBase.set(baseId, {
      started: sum.started + 1,
      done: sum.done + Number(status === 'completed'),
      waiting: sum.waiting + Number(status === 'submitted'),
    })
  }
  return byBase
}

/** The one thing a base says during a game: answers waiting beat progress, progress beats access. */
export function liveBaseState({ hidden, closed, teams, summary = none }: {
  hidden: boolean
  closed: boolean
  teams: number
  summary?: BaseSummary
}): BasePinState {
  if (summary.waiting) return 'submitted'
  if (teams > 0 && summary.done >= teams) return 'completed'
  if (summary.started) return 'checked_in'
  if (closed) return 'locked'
  return hidden ? 'hidden' : 'not_visited'
}

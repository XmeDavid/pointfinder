import type { BroadcastLeaderboardEntry, BroadcastProgress } from '@/lib/api/broadcast'
import type { BasePinState } from '@/components/map/basePinState'

export interface ProgressTally {
  /** Teams that finished each base. */
  byBase: Map<string, number>
  /** Bases each team finished. */
  byTeam: Map<string, number>
  /** Bases where at least one team has been. */
  visited: Set<string>
}

export function tallyProgress(progress: readonly BroadcastProgress[]): ProgressTally {
  const byBase = new Map<string, number>(), byTeam = new Map<string, number>(), visited = new Set<string>()
  for (const { baseId, teamId, status } of progress) {
    if (status !== 'not_visited') visited.add(baseId)
    if (status !== 'completed') continue
    byBase.set(baseId, (byBase.get(baseId) ?? 0) + 1)
    byTeam.set(teamId, (byTeam.get(teamId) ?? 0) + 1)
  }
  return { byBase, byTeam, visited }
}

export function baseState(baseId: string, tally: ProgressTally, totalTeams: number): BasePinState {
  if (!tally.visited.has(baseId)) return 'not_visited'
  return (tally.byBase.get(baseId) ?? 0) >= totalTeams ? 'completed' : 'checked_in'
}

export type RankedTeam = BroadcastLeaderboardEntry & { rank: number }

/** Highest score first. Teams with the same score share their place. */
export function rankTeams(entries: readonly BroadcastLeaderboardEntry[]): RankedTeam[] {
  const sorted = [...entries].sort((a, b) => b.points - a.points)
  return sorted.map((entry) => ({ ...entry, rank: sorted.findIndex((other) => other.points === entry.points) + 1 }))
}

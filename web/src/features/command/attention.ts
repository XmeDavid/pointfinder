import type { Team, TeamBaseProgress, TeamLocation } from '@/types'

/** The point where the leaderboard already says "no signal". */
export const QUIET_MS = 10 * 60_000
/** Long enough at one base without an answer to be worth a look. */
export const STUCK_MS = 20 * 60_000

export interface TeamAttention {
  team: Team
  /** Time since anyone in the team was last located. */
  quietMs?: number
  /** The base the team reached last and has not answered yet. */
  stuck?: { baseId: string; ms: number }
}

/** Freshest position time per team, in milliseconds. */
export function lastSeenByTeam(locations: TeamLocation[]): Map<string, number> {
  const seen = new Map<string, number>()
  for (const { teamId, updatedAt } of locations) {
    seen.set(teamId, Math.max(seen.get(teamId) ?? 0, new Date(updatedAt).getTime()))
  }
  return seen
}

/**
 * Teams worth a look, longest wait first. A team that never shared a position is not listed:
 * sharing is the players' choice, so its absence says nothing.
 */
export function teamsToCheck(teams: Team[], locations: TeamLocation[], progress: TeamBaseProgress[], now: number): TeamAttention[] {
  const seen = lastSeenByTeam(locations)
  const latest = new Map<string, TeamBaseProgress & { checkedInAt: string }>()
  for (const row of progress) {
    if (row.checkedInAt && row.checkedInAt > (latest.get(row.teamId)?.checkedInAt ?? '')) latest.set(row.teamId, { ...row, checkedInAt: row.checkedInAt })
  }
  return teams.flatMap((team): TeamAttention[] => {
    const last = seen.get(team.id)
    const quietMs = last != null && now - last > QUIET_MS ? now - last : undefined
    const row = latest.get(team.id)
    const ms = row?.status === 'checked_in' ? now - new Date(row.checkedInAt).getTime() : 0
    const stuck = row && ms > STUCK_MS ? { baseId: row.baseId, ms } : undefined
    return quietMs || stuck ? [{ team, quietMs, stuck }] : []
  }).sort((a, b) => Math.max(b.quietMs ?? 0, b.stuck?.ms ?? 0) - Math.max(a.quietMs ?? 0, a.stuck?.ms ?? 0))
}

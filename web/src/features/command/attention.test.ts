import { describe, expect, it } from 'vitest'
import { createMockTeam } from '@/test/factories/team'
import type { TeamBaseProgress, TeamLocation } from '@/types'
import { teamsToCheck } from './attention'

const now = Date.parse('2026-06-01T12:00:00Z')
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
const location = (teamId: string, minutes: number): TeamLocation => ({ teamId, playerId: `${teamId}-${minutes}`, lat: 0, lng: 0, updatedAt: ago(minutes) }) as TeamLocation
const row = (teamId: string, baseId: string, status: TeamBaseProgress['status'], minutes: number): TeamBaseProgress => ({ teamId, baseId, status, checkedInAt: ago(minutes) })
const a = createMockTeam({ id: 'a' })
const b = createMockTeam({ id: 'b' })

describe('teamsToCheck', () => {
  it('lists a team only when its freshest position is old', () => {
    expect(teamsToCheck([a, b], [location('a', 40), location('a', 2), location('b', 25)], [], now).map(({ team, quietMs }) => [team.id, quietMs])).toEqual([['b', 25 * 60_000]])
  })

  it('says nothing about a team that never shared a position', () => {
    expect(teamsToCheck([a], [], [], now)).toEqual([])
  })

  it('counts a team as stuck only at the base it reached last, while it has not answered', () => {
    const rows = [row('a', 'one', 'checked_in', 60), row('a', 'two', 'submitted', 30), row('b', 'one', 'completed', 90), row('b', 'two', 'checked_in', 45)]
    expect(teamsToCheck([a, b], [], rows, now)).toEqual([{ team: b, quietMs: undefined, stuck: { baseId: 'two', ms: 45 * 60_000 } }])
  })

  it('puts the longest wait first', () => {
    expect(teamsToCheck([a, b], [location('a', 15), location('b', 50)], [], now).map(({ team }) => team.id)).toEqual(['b', 'a'])
  })
})

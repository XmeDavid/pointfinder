import type { SnapshotLeaderboardEntry } from '@/types'

export function rankStandings(entries: readonly SnapshotLeaderboardEntry[]) {
  const sorted = [...entries].sort((left, right) => right.points - left.points)
  let rank = 1
  return sorted.map((entry, index) => {
    if (index > 0 && entry.points !== sorted[index - 1].points) rank = index + 1
    return { ...entry, rank }
  })
}

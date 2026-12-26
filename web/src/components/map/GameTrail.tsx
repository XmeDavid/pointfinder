import { useMemo } from 'react'
import type { GameStatus } from '@/types'
import { cn } from '@/lib/utils/cn'
import { basePinPath } from './basePinState'
import { TRAIL_BOX, trailPath, trailPoints, type Point, type TrailPosition } from './gameTrailShape'

const pins: Record<GameStatus, string> = {
  live: 'fill-success stroke-card',
  setup: 'fill-brand stroke-card',
  ended: 'fill-muted-foreground stroke-card',
}

/** Where a game without bases will grow: a path nobody has walked yet. */
const BLANK: Point[] = [[52, 84], [122, 52], [198, 82], [268, 48]]

export interface GameTrailProps {
  positions: readonly TrailPosition[]
  status: GameStatus
  className?: string
}

/**
 * A game's face: its real base positions as pins along a dashed path, north up. Drawn from the
 * coordinates alone, so it needs no map tiles and is the same every time. Decorative; say the
 * number of bases beside it.
 */
export function GameTrail({ positions, status, className }: GameTrailProps) {
  const points = useMemo(() => trailPoints(positions), [positions])
  const blank = points.length === 0
  const shown = blank ? BLANK : points
  const width = shown.length > 24 ? 10 : shown.length > 12 ? 14 : 20
  return (
    <svg
      viewBox={`0 0 ${TRAIL_BOX.width} ${TRAIL_BOX.height}`}
      className={cn('block w-full bg-[var(--pf-color-surface-map)]', className)}
      data-testid="game-trail"
      data-pins={points.length}
      aria-hidden
    >
      <path d={trailPath(shown)} fill="none" strokeWidth={2} strokeLinecap="round" strokeDasharray="1 6" className="stroke-muted-foreground" />
      {/* Southern pins last, so they stand in front. */}
      {[...shown].sort((a, b) => a[1] - b[1]).map(([x, y]) => (
        <path
          key={`${x} ${y}`}
          d={basePinPath}
          transform={`translate(${x} ${y}) scale(${width / 32}) translate(-16 -39)`}
          strokeWidth={2.5}
          strokeDasharray={blank ? '4 3' : undefined}
          className={blank ? 'fill-card stroke-muted-foreground' : pins[status]}
        />
      ))}
    </svg>
  )
}

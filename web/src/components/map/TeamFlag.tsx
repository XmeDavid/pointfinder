import { getReadableTextColor } from '@/lib/colorContrast'
import { cn } from '@/lib/utils/cn'

export interface TeamFlagProps {
  name: string
  color: string
  /** How old the position is, when it is old enough to doubt. */
  age?: string
  side?: 'left' | 'right'
  /** From the ground to the top of the flag, in pixels. */
  height?: number
  /** False when there is no room: the colour stays, the name shows on hover and focus. */
  named?: boolean
  interactive?: boolean
}

/**
 * A team on the map: a flag in its colour, planted where the team was last seen. Bases are pins, teams are flags.
 * Only the pole takes up room, so anchor it to a map by its bottom centre whichever way it flies.
 */
export function TeamFlag({ name, color, age, side = 'right', height = 38, named = true, interactive = true }: TeamFlagProps) {
  const Element = interactive ? 'button' : 'span'
  const hiddenName = !named && 'hidden group-hover:block group-focus-visible:block'
  return (
    <Element
      type={interactive ? 'button' : undefined}
      aria-label={age ? `${name}, ${age}` : name}
      data-stale={!!age || undefined}
      className={cn('group relative block w-0.5 outline-none', interactive && 'cursor-pointer')}
      style={{ height }}
    >
      <span aria-hidden className="absolute inset-0 rounded-full" style={{ backgroundColor: color }} />
      <span aria-hidden className={cn('absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border-2', age ? 'border-dashed bg-card' : 'border-card')} style={age ? { borderColor: color } : { backgroundColor: color }} />
      <span
        aria-hidden
        className={cn(
          'absolute top-0 flex h-5.5 w-max min-w-4 max-w-[150px] items-center gap-1 text-xs font-semibold leading-5 shadow-panel ring-ring before:absolute before:-inset-y-2 before:inset-x-0 group-focus-visible:ring-2',
          side === 'left' ? 'right-0 rounded-l-md pl-2 pr-1.5' : 'left-0 rounded-r-md pl-1.5 pr-2',
          age && 'border border-dashed bg-card text-muted-foreground',
        )}
        style={age ? { borderColor: color } : { backgroundColor: color, color: getReadableTextColor(color) }}
      >
        <span className={cn('truncate', hiddenName)}>{name}</span>
        {age && <span className={cn('shrink-0 font-normal tabular-nums', hiddenName)}>{age}</span>}
      </span>
    </Element>
  )
}

import type { ReactNode } from 'react'
import { Check, Lock } from 'lucide-react'
import { cn } from '@/lib/utils/cn'

export type TrailStopState = 'done' | 'current' | 'todo' | 'locked'

export interface TrailStop {
  id: string
  label: ReactNode
  hint?: ReactNode
  state: TrailStopState
  /** Stands in for the numbered dot, such as the pin of the base this stop is. At most 24 px wide. */
  marker?: ReactNode
  /** Extra content under the stop, such as an action. */
  children?: ReactNode
}

export interface TrailProps {
  stops: TrailStop[]
  orientation?: 'vertical' | 'horizontal'
  /** What the trail is, for assistive technology. */
  label: string
  /** Said after a stop that is done, current or locked; colour is never the only sign. */
  stateLabels: Record<TrailStopState, string>
  className?: string
}

const dot: Record<TrailStopState, string> = {
  done: 'border-success bg-success text-success-foreground',
  current: 'border-primary bg-card text-primary ring-4 ring-primary/15',
  todo: 'border-border bg-card text-muted-foreground',
  locked: 'border-border bg-muted text-muted-foreground',
}

/** The product's one way to show progress: stops along a dashed path that turns solid behind you. */
export function Trail({ stops, orientation = 'vertical', label, stateLabels, className }: TrailProps) {
  const across = orientation === 'horizontal'
  return (
    <ol aria-label={label} className={cn(across ? 'flex w-full' : 'flex flex-col', className)}>
      {stops.map((stop, index) => {
        const last = index === stops.length - 1
        return (
          <li key={stop.id} aria-current={stop.state === 'current' ? 'step' : undefined} data-state={stop.state}
            className={cn('relative flex min-w-0', across ? 'flex-1 flex-col items-center gap-2 px-1 text-center' : 'gap-3 pb-5 last:pb-0')}>
            {!last && (
              <span aria-hidden className={cn(
                'absolute border-dashed',
                across ? 'left-[calc(50%+1rem)] right-[calc(-50%+1rem)] top-3 border-t-2' : cn('bottom-0 left-3 -translate-x-1/2 border-l-2', stop.marker ? 'top-9' : 'top-7'),
                stop.state === 'done' ? 'border-solid border-success' : 'border-border',
              )} />
            )}
            {stop.marker ? <span aria-hidden className="relative w-6 shrink-0">{stop.marker}</span> : <span aria-hidden className={cn('relative grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 font-display text-xs font-bold tabular-nums', dot[stop.state])}>
              {stop.state === 'done' ? <Check size={14} strokeWidth={3} /> : stop.state === 'locked' ? <Lock size={11} strokeWidth={2.5} /> : index + 1}
            </span>}
            <div className={cn('min-w-0', !across && 'flex-1')}>
              <div className={cn('text-sm font-medium', stop.state === 'todo' || stop.state === 'locked' ? 'text-muted-foreground' : 'text-foreground')}>
                {stop.label}
                <span className="sr-only">, {stateLabels[stop.state]}</span>
              </div>
              {stop.hint && <div className="text-xs text-muted-foreground">{stop.hint}</div>}
              {stop.children}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

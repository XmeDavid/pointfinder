import { Check, Clock3, EyeOff, Lock, MapPin, Nfc, RotateCcw, Unlink } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils/cn'
import { basePinPath, pinWidths, type BasePinState } from './basePinState'

const looks: Record<BasePinState, { icon: LucideIcon; body: string; glyph: string; dashed?: boolean }> = {
  not_visited: { icon: MapPin, body: 'fill-card stroke-muted-foreground', glyph: 'text-muted-foreground' },
  checked_in: { icon: Nfc, body: 'fill-info stroke-card', glyph: 'text-info-foreground' },
  submitted: { icon: Clock3, body: 'fill-warning stroke-card', glyph: 'text-warning-foreground' },
  completed: { icon: Check, body: 'fill-success stroke-card', glyph: 'text-success-foreground' },
  rejected: { icon: RotateCcw, body: 'fill-destructive stroke-card', glyph: 'text-destructive-foreground' },
  ready: { icon: MapPin, body: 'fill-brand-tile stroke-card', glyph: 'text-brand-tile-foreground' },
  unlinked: { icon: Unlink, body: 'fill-card stroke-warning', glyph: 'text-warning', dashed: true },
  locked: { icon: Lock, body: 'fill-muted stroke-muted-foreground', glyph: 'text-muted-foreground' },
  hidden: { icon: EyeOff, body: 'fill-card stroke-muted-foreground', glyph: 'text-muted-foreground', dashed: true },
}

const RING = 2 * Math.PI * 9.75

export interface BasePinProps {
  state: BasePinState
  /** Name drawn beside the tip. Always pass it on a map people read. */
  label?: string
  /** Text inside the head instead of the icon: a route position ("3") or a tally ("4/6"). */
  text?: string
  /** 0 to 1. Draws how far the teams are around the head. */
  progress?: number
  /** Things waiting here, such as answers to review. */
  waiting?: number
  size?: 'sm' | 'md' | 'lg'
  selected?: boolean
  dimmed?: boolean
  className?: string
  labelClassName?: string
}

/**
 * A base, everywhere: maps, lists, legends, empty states and the public site draw this one shape.
 * State shows as colour and icon together. Pure SVG; anchor it to a map by its bottom centre.
 * It is decorative on its own, so the control around it carries the accessible name.
 */
export function BasePin({ state, label, text, progress, waiting, size, selected = false, dimmed = false, className, labelClassName }: BasePinProps) {
  const look = looks[state]
  const Icon = look.icon
  const width = pinWidths[size ?? (selected ? 'lg' : 'md')]
  return (
    <span className={cn('relative inline-flex flex-col items-center transition-opacity', dimmed && 'opacity-35', className)} data-state={state} aria-hidden>
      <span className="relative block" style={{ width, height: width * 1.25 }}>
        {selected && <span className="absolute -bottom-1 left-1/2 h-2.5 w-7 -translate-x-1/2 rounded-[50%] bg-foreground/25 ring-2 ring-card" />}
        <svg viewBox="0 0 32 40" width={width} height={width * 1.25} className="relative block drop-shadow-sm">
          <path d={basePinPath} className={look.body} strokeWidth={2} strokeDasharray={look.dashed ? '4 2.5' : undefined} strokeLinejoin="round" />
          {progress != null && (
            <g transform="rotate(-90 16 16)" fill="none" strokeWidth={2.25}>
              <circle cx={16} cy={16} r={9.75} className={cn('stroke-current opacity-25', look.glyph)} />
              <circle cx={16} cy={16} r={9.75} className={cn('stroke-current', look.glyph)} strokeDasharray={RING} strokeDashoffset={RING * (1 - Math.min(1, Math.max(0, progress)))} strokeLinecap="round" />
            </g>
          )}
        </svg>
        <span className={cn('absolute inset-x-0 top-0 grid place-items-center', look.glyph)} style={{ height: width }}>
          {text
            ? <span className="font-display font-bold leading-none tabular-nums" style={{ fontSize: width * (text.length > 2 ? 0.3 : 0.42) }}>{text}</span>
            : <Icon size={width * (progress != null ? 0.34 : 0.46)} strokeWidth={2.5} />}
        </span>
        {!!waiting && (
          <span className="absolute -right-2 -top-1.5 min-w-4.5 rounded-full border-2 border-card bg-warning px-1 text-center text-[10px] font-bold leading-3.5 tabular-nums text-warning-foreground">
            {waiting > 9 ? '9+' : waiting}
          </span>
        )}
      </span>
      {label && (
        <span className={cn('mt-1 max-w-32 truncate rounded-md bg-card/95 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-foreground shadow-panel', selected && 'max-w-48 bg-foreground text-xs text-background', labelClassName)}>
          {label}
        </span>
      )}
    </span>
  )
}

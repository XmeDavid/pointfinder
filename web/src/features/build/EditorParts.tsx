import { useEffect, useRef, type ComponentPropsWithoutRef, type ReactNode } from 'react'
import { ChevronDown, Trash2 } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** The body of one editor: groups in one column, with the footer always in reach at the bottom. */
export function Editor({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn('flex min-h-full flex-col divide-y divide-border *:px-4', className)} {...props} />
}

/** One group of related questions. */
export function EditorSection({ title, hint, action, children, className, ...props }: Omit<ComponentPropsWithoutRef<'section'>, 'title'> & {
  title?: ReactNode
  hint?: ReactNode
  action?: ReactNode
}) {
  return (
    <section className={cn('space-y-3 py-5', className)} {...props}>
      {title && (
        <div>
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3">
            <h3 className="font-display text-base font-bold text-foreground">{title}</h3>
            {action}
          </div>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
      )}
      {children}
    </section>
  )
}

/** Something most bases, challenges or games never need. It says what it holds, and opens by itself once used. */
export function FoldedSection({ title, summary, configured = false, children, ...props }: Omit<ComponentPropsWithoutRef<'details'>, 'title'> & {
  title: string
  /** What is set now, readable without opening. */
  summary?: ReactNode
  configured?: boolean
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (configured && ref.current) ref.current.open = true
  }, [configured])
  return (
    <details ref={ref} className="group" {...props}>
      <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
        <span className="shrink-0 text-sm font-semibold text-foreground">{title}</span>
        <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground group-open:invisible">{summary}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 pb-5 pt-1">{children}</div>
    </details>
  )
}

export function Field({ label, htmlFor, hint, children }: { label: ReactNode; htmlFor?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-foreground">{label}</label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** One of a few, all visible. Every option is its own toggle button. */
export function Choices<T extends string>({ value, options, onChange, testId, label, disabled, ...props }: Omit<ComponentPropsWithoutRef<'div'>, 'onChange'> & {
  value: T
  options: Array<{ value: T; label: string; icon?: ReactNode; locked?: boolean; describedBy?: string }>
  onChange: (value: T) => void
  testId: (value: T) => string
  label: string
  disabled?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2" {...props}>
      {options.map((option) => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            aria-disabled={option.locked || undefined}
            aria-describedby={option.locked ? option.describedBy : undefined}
            data-testid={testId(option.value)}
            onClick={() => { if (!option.locked) onChange(option.value) }}
            className={cn(
              options.length < 4 && 'flex-auto',
              'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
              on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-background text-foreground hover:bg-muted',
            )}
          >
            {option.icon}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function SwitchRow({ id, label, hint, ...props }: { id: string; label: ReactNode; hint?: ReactNode } & ComponentPropsWithoutRef<typeof Switch>) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <div className="min-w-0 flex-1 py-1.5">
        <label htmlFor={id} className="block cursor-pointer text-sm text-foreground">{label}</label>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} {...props} />
    </div>
  )
}

/** Saving never scrolls away. */
export function EditorFooter({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={cn('sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-3 border-t border-border bg-card py-3', className)} {...props} />
}

/** The way out, on its own at the end and never beside the save button. */
export function DeleteRow({ children, note, ...props }: ComponentPropsWithoutRef<typeof Button> & { note?: ReactNode }) {
  return (
    <div className="pb-6 pt-5">
      <Button type="button" variant="ghost" className="-ml-3 min-h-11 px-3 text-destructive hover:bg-destructive/10 hover:text-destructive" {...props}>
        <Trash2 className="h-4 w-4" aria-hidden />
        {children}
      </Button>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}

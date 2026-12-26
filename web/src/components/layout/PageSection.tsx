import { useId, type HTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/utils/cn'

export interface PageSectionProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title: ReactNode
  /** One sentence on what this group is, when the title is not enough. */
  hint?: ReactNode
  /** Rows on one sheet (the default), or children that bring their own surfaces. */
  sheet?: boolean
}

/** One group on a page of settings or facts: what it is beside the thing itself, stacked on a phone. */
export function PageSection({ title, hint, sheet = true, className, children, ...props }: PageSectionProps) {
  const heading = useId()
  return (
    <section
      aria-labelledby={heading}
      className={cn('grid gap-x-10 gap-y-3 border-t border-border py-7 first:border-t-0 first:pt-0 last:pb-0 lg:grid-cols-[15rem_minmax(0,1fr)]', className)}
      {...props}
    >
      <div>
        <h2 id={heading} className="font-display text-xl font-bold">{title}</h2>
        {hint && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{hint}</p>}
      </div>
      <div className={cn('min-w-0', sheet && 'divide-y divide-border rounded-lg border border-border bg-card px-4')}>{children}</div>
    </section>
  )
}

/** One line on a section's sheet. On a phone a plain fact stays beside its label; anything richer goes below it. */
export function PageRow({ label, action, children, className, ...props }: { label: ReactNode; action?: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const fact = !action && (typeof children === 'string' || typeof children === 'number')
  return (
    <div className={cn('flex items-center gap-x-4 gap-y-1 py-2.5 text-sm sm:min-h-14', fact ? 'min-h-11' : 'min-h-14 flex-wrap', className)} {...props}>
      <span className={cn('text-muted-foreground sm:w-40 sm:shrink-0', !fact && 'w-full')}>{label}</span>
      <div className={cn('min-w-0 flex-1 break-words font-medium', fact && 'text-right sm:text-left')}>{children}</div>
      {action}
    </div>
  )
}

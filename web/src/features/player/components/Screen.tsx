import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/components'

/** Full-height phone screen with safe-area padding: a way back, one title, the content. `bottomBar` is pinned above the home indicator. */
export function Screen({ children, back, title, bottomBar, className }: {
  children: ReactNode
  back?: { to: string; label: string; state?: unknown; onClick?: () => void }
  title?: ReactNode
  bottomBar?: ReactNode
  className?: string
}) {
  return (
    <main className={cn('min-h-dvh flex flex-col bg-background text-foreground', className)}>
      <div className="safe-page mx-auto w-full max-w-2xl flex-1 flex flex-col gap-4 has-[[data-action-bar]]:pb-[calc(var(--safe-bottom)+7rem)]">
        {back && (
          <Link to={back.to} state={back.state} onClick={back.onClick} className="-ml-2 inline-flex min-h-11 w-fit items-center gap-1 rounded-md px-2 text-base font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronLeft className="h-5 w-5" aria-hidden /> {back.label}
          </Link>
        )}
        {title && <h1 className="text-balance text-3xl font-bold leading-tight">{title}</h1>}
        {children}
      </div>
      {bottomBar && (
        <div className="safe-gutter sticky bottom-0 bg-background border-t border-border pt-3 pb-[calc(var(--safe-bottom)+12px)]">{bottomBar}</div>
      )}
    </main>
  )
}

/** The one main action, always under the thumb. It can sit inside a form anywhere on the screen. */
export function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div data-action-bar className="safe-gutter fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background pt-3 pb-[calc(var(--safe-bottom)+12px)]">
      <div className="mx-auto flex w-full max-w-[40rem] gap-2 [&>*]:h-12 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:px-4 [&>*]:text-base [&>*]:font-semibold">{children}</div>
    </div>
  )
}

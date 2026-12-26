import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export interface PageHeaderProps {
  title: ReactNode
  /** One sentence: what this page is for, or what is waiting on it. */
  intro?: ReactNode
  back?: { to: string; label: string; testId?: string }
  actions?: ReactNode
}

/** The top of every page in the frame. It takes focus when it appears, so a new page is announced and starts at its top. */
export function PageHeader({ title, intro, back, actions }: PageHeaderProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    document.documentElement.scrollTop = 0
  }, [])
  return (
    <header className="mb-6 md:mb-8">
      {back && (
        <Link to={back.to} data-testid={back.testId} className="-ml-1 mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft size={16} aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-2xl">
          <h1 ref={heading} tabIndex={-1} className="break-words font-display text-3xl font-bold leading-tight text-balance outline-none md:text-4xl">{title}</h1>
          {intro && <p className="mt-1.5 text-muted-foreground">{intro}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  )
}

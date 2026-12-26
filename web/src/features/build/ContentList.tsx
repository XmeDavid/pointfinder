import type { ReactNode } from 'react'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Spinner } from '@/components/feedback/Spinner'
import { cn } from '@/lib/utils'

/** The scrolling part of every list in the content panel, with its loading, failed and empty states. */
export function ContentList({ loading, failed, onRetry, empty, emptyHint, children, ...props }: {
  loading?: boolean
  failed?: boolean
  onRetry?: () => void
  /** Set when there is nothing to show; says why. */
  empty?: string | false
  emptyHint?: string
  children: ReactNode
  'data-testid'?: string
}) {
  const { t } = useTranslation()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-2" {...props}>
      {loading ? (
        <Spinner />
      ) : failed ? (
        <ErrorState className="h-auto" title={t('common.error')} retryLabel={t('common.retry')} onRetry={onRetry} />
      ) : empty ? (
        <EmptyState className="h-auto py-8" title={empty} description={emptyHint} />
      ) : (
        children
      )}
    </div>
  )
}

/** One thing in a content list: what it is, where it belongs, and what it still needs. */
export function ContentRow({ lead, title, trailing, meta, missing, selected, onSelect, ...props }: {
  lead: ReactNode
  title: string
  trailing?: ReactNode
  meta?: ReactNode
  /** Shown first and in the warning colour. */
  missing?: string
  selected: boolean
  onSelect: () => void
  'data-testid': string
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected || undefined}
      className={cn(
        'flex min-h-15 w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
        selected ? 'bg-primary/10' : 'hover:bg-muted',
      )}
      {...props}
    >
      <span className="flex w-8 shrink-0 justify-center">{lead}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
          {missing && (
            <span className="inline-flex items-center gap-1 font-medium text-warning">
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {missing}
            </span>
          )}
          {meta}
        </span>
      </span>
      {trailing && <span className="shrink-0 text-right">{trailing}</span>}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
    </button>
  )
}

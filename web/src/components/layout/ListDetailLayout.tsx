import type { HTMLAttributes, ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** One pane at every width: the list, then the chosen item in its place with a way back. */
export function ListDetailLayout({ heading, action, list, selected, onBack, backLabel, children, className, ...props }: HTMLAttributes<HTMLDivElement> & {
  heading?: string
  /** Stays in reach in both panes, usually "New …". */
  action?: ReactNode
  list: ReactNode
  selected: boolean
  onBack: () => void
  backLabel?: string
}) {
  const { t } = useTranslation()
  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', className)} {...props}>
      {(selected || heading || action) && (
        <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
          {selected ? (
            <Button variant="ghost" onClick={onBack} className="-ml-2 min-h-11 min-w-0 justify-start px-2" data-testid="detail-back">
              <ArrowLeft className="mr-2 h-4 w-4 shrink-0" aria-hidden />
              <span className="truncate">{backLabel ?? t('common.back')}</span>
            </Button>
          ) : heading && (
            <h2 className="min-w-0 truncate pl-1 text-lg font-bold text-foreground">
              {heading}
            </h2>
          )}
          {action && <div className="ml-auto shrink-0">{action}</div>}
        </div>
      )}
      <div className={cn('min-h-0 min-w-0 flex-1', selected ? 'overflow-y-auto' : 'flex flex-col')}>
        {selected ? children : list}
      </div>
    </div>
  )
}

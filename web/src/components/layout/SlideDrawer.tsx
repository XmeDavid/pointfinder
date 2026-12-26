import { useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { cn } from '@/lib/utils'

interface SlideDrawerProps {
  open: boolean
  onClose: () => void
  children: React.ReactNode
  /** Width beside the map from `md` up. A phone always gets the full width. */
  width?: string
  title?: string
  /** On a phone, offers to lower the sheet so the map shows above it. */
  peekable?: boolean
}

/**
 * The workspace's one working panel. From `md` up it is docked beside the map, which stays
 * bright and clickable; on a phone it is a full-height sheet that can be lowered to see the map.
 */
export function SlideDrawer({ open, ...props }: SlideDrawerProps) {
  return <AnimatePresence>{open && <Panel key="panel" {...props} />}</AnimatePresence>
}

function Panel({ onClose, children, width = 'md:w-[24rem] lg:w-[27rem]', title, peekable = false }: Omit<SlideDrawerProps, 'open'>) {
  const { t } = useTranslation()
  const phone = useIsMobile()
  const [peek, setPeek] = useState(false)
  const lowered = phone && peekable && peek
  const away = phone ? { opacity: 0, y: 40 } : { opacity: 0, x: -20 }
  return (
    <motion.div
      data-testid="slide-drawer"
      data-map-cover
      data-peek={lowered || undefined}
      className={cn(
        'fixed inset-x-0 bottom-0 z-50 flex flex-col border-border bg-card shadow-modal',
        lowered ? 'h-[52dvh] rounded-t-2xl border-t pb-[var(--safe-bottom)]' : 'safe-area top-0',
        'md:absolute md:inset-x-auto md:bottom-3 md:left-3 md:top-[var(--workspace-top)] md:z-40 md:h-auto md:max-w-[calc(100%-1.5rem)] md:overflow-hidden md:rounded-xl md:border md:p-0 md:shadow-overlay',
        width,
      )}
      initial={away}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={away}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      {peekable && (
        <button
          type="button"
          aria-pressed={lowered}
          onClick={() => setPeek((value) => !value)}
          data-testid="sheet-peek"
          className="flex min-h-11 w-full shrink-0 items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground md:hidden"
        >
          {lowered ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
          {t(lowered ? 'workspace.panel.raise' : 'workspace.panel.seeMap')}
        </button>
      )}
      {title && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border py-2 pl-4 pr-2">
          <h2 className="truncate text-lg font-bold text-foreground">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-label={t('common.close')}
            data-testid="slide-drawer-close"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </motion.div>
  )
}

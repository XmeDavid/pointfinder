import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Minus, Plus, X, type LucideIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { AuthMedia } from './AuthMedia'

const ZOOM = [1, 1.5, 2, 3, 4]

/** The original photos, whole at first, then as close as the organizer needs. */
export function MediaLightbox({ urls, initialIndex, onClose }: { urls: string[]; initialIndex: number; onClose: () => void }) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(initialIndex)
  const [step, setStep] = useState(0)

  const show = (next: number) => {
    if (next < 0 || next >= urls.length) return
    setIndex(next)
    setStep(0)
  }
  const zoom = (by: number) => setStep((now) => Math.min(ZOOM.length - 1, Math.max(0, now + by)))

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent
        data-testid="media-lightbox"
        className="flex h-full max-w-none flex-col gap-2 overflow-hidden rounded-none border-0 bg-background p-2 md:p-3"
        onKeyDownCapture={(e) => {
          // Review's own keys must not decide anything while a photo is open; Tab and Escape stay with the dialog.
          const action = { ArrowLeft: () => show(index - 1), ArrowRight: () => show(index + 1), '+': () => zoom(1), '=': () => zoom(1), '-': () => zoom(-1), 0: () => setStep(0) }[e.key]
          action?.()
          if (action) e.preventDefault()
          if (!['Tab', 'Escape'].includes(e.key)) e.stopPropagation()
        }}
      >
        <div className="flex shrink-0 items-center gap-1">
          <Tool icon={X} label={t('common.close')} onClick={onClose} />
          <DialogTitle className="min-w-0 flex-1 truncate px-2 text-sm font-medium tracking-normal">{t('submissions.altFile', { index: index + 1 })}{urls.length > 1 && ` / ${urls.length}`}</DialogTitle>
          <Tool icon={Minus} label={t('review.photo.zoomOut')} disabled={step === 0} onClick={() => zoom(-1)} />
          <span aria-live="polite" className="w-12 text-center text-sm tabular-nums">{ZOOM[step] * 100}%</span>
          <Tool icon={Plus} label={t('review.photo.zoomIn')} disabled={step === ZOOM.length - 1} onClick={() => zoom(1)} />
        </div>
        <div className="relative min-h-0 flex-1">
          <div className="h-full overflow-auto rounded-md bg-muted">
            <div
              className={cn('grid place-items-center', step === 0 ? 'cursor-zoom-in' : 'cursor-zoom-out')}
              style={{ width: `${ZOOM[step] * 100}%`, height: `${ZOOM[step] * 100}%` }}
              onClick={() => setStep(step === 0 ? 2 : 0)}
            >
              <AuthMedia url={urls[index]} alt={t('submissions.altFile', { index: index + 1 })} className="h-full min-h-0 w-full min-w-0" />
            </div>
          </div>
          {index > 0 && <Tool icon={ChevronLeft} label={t('review.photo.previous')} onClick={() => show(index - 1)} className="absolute left-2 top-1/2 -translate-y-1/2" />}
          {index < urls.length - 1 && <Tool icon={ChevronRight} label={t('review.photo.next')} onClick={() => show(index + 1)} className="absolute right-2 top-1/2 -translate-y-1/2" />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Tool({ icon: Icon, label, disabled, onClick, className }: { icon: LucideIcon; label: string; disabled?: boolean; onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cn(
      'grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-md border border-border bg-card outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40',
      className,
    )}>
      <Icon size={20} aria-hidden />
    </button>
  )
}

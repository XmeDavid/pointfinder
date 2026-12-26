import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { AnimatePresence } from 'motion/react'
import { Link, useLocation } from 'react-router-dom'
import { X } from 'lucide-react'
import { BasePin, Button, buttonVariants, cn } from '@/components'
import { useArrivalNotices, type ArrivalNotice } from '@/app/player/arrivalNotices'
import { ArrivalMoment } from './ArrivalMoment'

function title(notice: ArrivalNotice, t: (key: string, options?: Record<string, unknown>) => string): string {
  if (!notice.title) return t('checkIn.foundUnknown')
  return notice.hidden ? t('checkIn.found', { name: notice.title }) : t('checkIn.arrived', { name: notice.title })
}

/**
 * App-wide arrivals, rendered once above the router outlet. On the map or at that very base the arrival
 * fills the screen for a moment; anywhere else it is a notice, so it never covers an answer being written.
 */
export function ArrivalToast() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { pathname } = useLocation()
  const { notices, dismiss } = useArrivalNotices()
  const moment = notices.find((n) => pathname === '/map' || pathname === `/base/${encodeURIComponent(n.baseId)}`)
  const momentId = moment?.id
  const done = useCallback(() => { if (momentId) dismiss(momentId) }, [momentId, dismiss])
  return (
    <>
      <AnimatePresence>{moment && <ArrivalMoment key={moment.id} notice={moment} onDone={done} />}</AnimatePresence>
      {notices.length > 0 && (
        <div className="safe-gutter pointer-events-none fixed inset-x-0 top-[calc(var(--safe-top)+8px)] z-40 mx-auto flex w-full max-w-2xl flex-col gap-2">
          {notices.filter((n) => n !== moment).map((notice) => (
            <div key={notice.id} className="pointer-events-auto flex items-center gap-3 rounded-xl border border-border bg-card p-3 text-foreground shadow-overlay" role="status" data-testid="player-arrival-notice">
              <BasePin state="checked_in" />
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg font-bold leading-tight">{title(notice, t)}</p>
                {notice.state === 'queued' && <p className="text-sm text-muted-foreground">{t('arrival.saved')}</p>}
              </div>
              {notice.state === 'synced' && (
                <Link className={cn(buttonVariants({ size: 'lg' }), 'px-4')} to={`/base/${encodeURIComponent(notice.baseId)}`} onClick={() => dismiss(notice.id)}>{t('map.open')}</Link>
              )}
              <Button variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label={t('common.close')} onClick={() => dismiss(notice.id)}><X size={18} aria-hidden /></Button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

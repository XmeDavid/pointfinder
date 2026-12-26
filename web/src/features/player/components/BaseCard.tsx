import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ChevronRight, MapPin, Nfc, QrCode } from 'lucide-react'
import { distanceM, missingPreviousBase, type BaseRoute } from '@pointfinder/game-core'
import { BasePin, Button, basePinStateOf, buttonVariants, cn } from '@/components'
import { isNative } from '@/platform'
import type { NextStop, OpenEntry } from '@/features/player/logbook'
import { formatDistance } from '@/features/player/distance'

const primary = 'w-full text-base font-semibold h-12'

export interface ScanActions {
  /** Offered only when the game uses them and this device can. */
  tag?: () => void
  code?: () => void
}

/** What a base says about itself in one line: its state, whether it still waits on this phone, and how far it is. */
// eslint-disable-next-line react-refresh/only-export-components
export function useBaseFacts() {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  return (entry: OpenEntry, fix?: { lat: number; lng: number } | null) => [
    t(`status.${entry.view.effectiveStatus}`),
    entry.view.pendingSync && t('status.waiting'),
    fix && entry.view.effectiveStatus === 'not_visited' && t('next.away', { distance: formatDistance(distanceM(fix, entry.view), i18n.resolvedLanguage) }),
  ].filter(Boolean).join(' · ')
}

/** The sheet under the map: one base and the one thing to do there. Other ways to check in stay reachable below it. */
export function BaseCard({ entry, reason, route, fix, nearest, live, scan, onShowNext }: {
  entry: OpenEntry
  /** Set when this is the suggested next stop, absent when the player picked the base. */
  reason?: NextStop['reason']
  route?: BaseRoute
  fix?: { lat: number; lng: number } | null
  /** The suggestion was made by distance. */
  nearest?: boolean
  live: boolean
  scan: ScanActions
  onShowNext: () => void
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const facts = useBaseFacts()
  const { view } = entry
  const status = view.effectiveStatus
  const href = `/base/${encodeURIComponent(entry.baseId)}`
  const missing = status === 'not_visited' && route ? missingPreviousBase(route, view) : null
  const eyebrow = reason === 'solve' ? t('next.here') : reason === 'retry' ? t('next.retry')
    : reason === 'go' ? (typeof view.sequenceNumber === 'number' ? t('baseOrder.next', { number: view.sequenceNumber }) : t(nearest ? 'next.nearest' : 'next.go'))
      : typeof view.sequenceNumber === 'number' ? t('baseOrder.baseNumber', { number: view.sequenceNumber, keyPrefix: '' }) : null

  const tag = scan.tag && { act: scan.tag, icon: <Nfc className="h-5 w-5" aria-hidden />, label: t('logbook.tapAny'), testId: undefined }
  const code = scan.code && { act: scan.code, icon: <QrCode className="h-5 w-5" aria-hidden />, label: t('checkIn.scanQr'), testId: 'player-map-scan-qr-btn' }
  const wants = live && status === 'not_visited' && missing === null ? view.checkInMethod : null
  const main = wants === 'NFC' && view.nfcLinked ? tag : wants === 'QR' ? code : undefined
  const others = [tag, code].filter((a) => a && a !== main)

  let action: ReactNode
  if (main) action = <Button className={primary} onClick={main.act} data-testid={main.testId}>{main.icon} {main.label}</Button>
  else if (typeof missing === 'number') action = <Button className={primary} onClick={onShowNext}>{t('baseOrder.showBase', { number: missing })}</Button>
  else {
    const label = !live ? 'next.open' : status === 'checked_in' ? 'next.solve' : status === 'rejected' ? 'next.tryAgain' : status === 'submitted' ? 'next.answer' : wants === 'LOCATION' && isNative() ? 'checkIn.imHere' : !isNative() && (wants === 'NFC' || wants === 'QR') ? 'next.how' : 'next.open'
    action = <Link to={href} className={cn(buttonVariants(), primary)}>{label === 'checkIn.imHere' && <MapPin className="h-5 w-5" aria-hidden />}{t(label)}</Link>
  }

  return (
    <section className="pointer-events-auto rounded-xl border border-border bg-card p-3 shadow-overlay" aria-label={entry.title || t('next.unnamed')} data-testid="player-base-card" data-base={entry.baseId}>
      <Link to={href} className="flex items-center gap-3 rounded-lg p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <BasePin state={basePinStateOf(status)} size="lg" text={status === 'not_visited' && view.sequenceNumber ? String(view.sequenceNumber) : undefined} />
        <span className="min-w-0 flex-1">
          {eyebrow && <span className="block text-sm font-medium text-muted-foreground">{eyebrow}</span>}
          <span className="line-clamp-2 font-display text-xl font-bold leading-tight">{entry.title || t('next.unnamed')}</span>
          {reason !== 'retry' && <span className="block text-sm text-muted-foreground">{typeof missing === 'number' ? t('baseOrder.visitFirst', { number: missing }) : facts(entry, fix)}</span>}
        </span>
        <ChevronRight size={20} className="shrink-0 text-muted-foreground" aria-hidden />
      </Link>
      <div className="mt-3 flex flex-col gap-2">
        {action}
        {others.length > 0 && <ScanRow actions={others} />}
      </div>
    </section>
  )
}

function ScanRow({ actions }: { actions: ({ act: () => void; icon: ReactNode; label: string; testId?: string } | undefined)[] }) {
  return <div className="flex gap-2">{actions.map((a) => a && <Button key={a.label} variant="outline" size="lg" className="min-w-0 flex-1 bg-card px-2" onClick={a.act} data-testid={a.testId}>{a.icon} <span className="truncate">{a.label}</span></Button>)}</div>
}

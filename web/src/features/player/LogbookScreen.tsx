import { useTranslation } from 'react-i18next'
import { Nfc, QrCode } from 'lucide-react'
import { Button, Skeleton } from '@/components'
import { EmptyState } from '@/components/feedback/EmptyState'
import { useAuth } from '@/app/player/services'
import { useLocationStore } from '@/app/player/locationStore'
import { usePlayerGame } from '@/features/player/usePlayerGame'
import { nextStop, openEntries } from '@/features/player/logbook'
import { isNative } from '@/platform'
import { ActionBar, Screen } from '@/features/player/components/Screen'
import { BaseRouteNotice } from './components/BaseRouteNotice'
import { Notice } from './components/Notice'
import { SyncBanner } from './components/SyncBanner'
import { TeamTrail } from './components/TeamTrail'
import { useBaseScan } from './components/useBaseScan'

/** The team's trail: how far it has come, where it is, and every base still to visit. Hidden bases stay unknown. */
export default function LogbookScreen() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const auth = useAuth()
  const game = usePlayerGame()
  const scan = useBaseScan()
  const fix = useLocationStore((s) => s.fix)
  if (auth.kind !== 'player') return null
  if (scan.scanner) return scan.scanner

  const status = game.snapshot?.game.status ?? auth.gameStatus
  const live = status === 'live'
  const { logbook } = game
  const next = live ? nextStop({ logbook, data: game.data, teamId: game.teamId, route: game.route, fix }) : null
  const methods = new Set((game.data?.bases ?? []).map((b) => b.checkInMethod ?? 'NFC'))
  const nextHidden = typeof game.route?.nextRequiredBaseNumber === 'number' && !openEntries(logbook).some((e) => e.view.sequenceNumber === game.route.nextRequiredBaseNumber)

  return (
    <Screen back={{ to: '/map', label: t('map.title') }} title={t('logbook.title')}>
      <header className="-mt-3 flex flex-col gap-3">
        <p className="text-lg text-muted-foreground">{auth.teamName} · {game.snapshot?.game.name ?? auth.gameName}</p>
        {logbook && logbook.summary.total > 0 && (
          <p className="flex items-baseline gap-2 text-lg" role="progressbar" aria-label={t('logbook.title')} aria-valuemin={0} aria-valuemax={logbook.summary.total} aria-valuenow={logbook.summary.completed}>
            <span className="font-display text-6xl font-bold leading-none tabular-nums">{logbook.summary.completed}</span>
            <span className="text-muted-foreground">{t('logbook.ofTotal', { count: logbook.summary.total })}</span>
          </p>
        )}
      </header>

      <SyncBanner fromCache={game.fromCache} pending={game.pending} needsAuth={game.needsAuth} onRetry={(id) => void game.retry(id)} onDiscard={(id) => void game.discard(id)} />
      {live && nextHidden && <BaseRouteNotice route={game.route} logbook={logbook} />}
      {scan.error && <Notice tone="destructive">{scan.error}</Notice>}
      {status === 'setup' && <Notice>{t('next.setup')}</Notice>}
      {status === 'ended' && <Notice>{t('logbook.ended')}</Notice>}
      {game.error && !logbook && <Notice tone="destructive">{game.error.message}</Notice>}

      {game.isLoading && !logbook && (
        <div className="flex flex-col gap-2" aria-busy><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
      )}
      {logbook && logbook.summary.total === 0 && <EmptyState scene="first-base" title={t('map.noBases')} description={t('next.noneHint')} />}
      {logbook && logbook.summary.total > 0 && <TeamTrail logbook={logbook} next={next} route={game.route} fix={fix} />}

      {isNative() && live && (methods.has('NFC') || methods.has('QR')) && (
        <ActionBar>
          {methods.has('NFC') && <Button onClick={() => void scan.tapTag()}><Nfc className="h-5 w-5" aria-hidden /> <span className="truncate">{t('logbook.tapAny')}</span></Button>}
          {methods.has('QR') && <Button variant={methods.has('NFC') ? 'outline' : 'default'} className={methods.has('NFC') ? 'bg-card' : undefined} onClick={() => void scan.scanCode()}><QrCode className="h-5 w-5" aria-hidden /> <span className="truncate">{t('checkIn.scanQr')}</span></Button>}
        </ActionBar>
      )}
    </Screen>
  )
}

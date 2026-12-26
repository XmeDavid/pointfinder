import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { MapPin, Nfc, QrCode } from 'lucide-react'
import type { BaseView } from '@pointfinder/game-core'
import { Button, buttonVariants } from '@/components'
import { isNative } from '@/platform'
import { GOOGLE_PLAY_URL, appStoreUrl } from '@/lib/appDownloads'
import { howClass, LocationCheckInPanel } from './LocationCheckInPanel'
import { ActionBar } from './Screen'

/** How to check in at this base with this device. A browser cannot read a tag itself, so it says what does work. */
export function CheckInPanel({ view, live, busy, claimable, onTag, onCode, onClaim }: {
  view: BaseView
  live: boolean
  busy: boolean
  claimable: boolean
  onTag: () => void
  onCode: () => void
  onClaim: () => void
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const native = isNative()
  if (view.checkInMethod === 'LOCATION') {
    return live ? <LocationCheckInPanel baseId={view.baseId} base={{ lat: view.lat, lng: view.lng, radiusM: view.checkInRadiusM ?? 15 }} onClaim={onClaim} claimable={claimable} busy={busy} />
      : <How title={t('how.location')} icon={<MapPin aria-hidden />} />
  }
  if (view.checkInMethod === 'QR') {
    return <>
      <How title={t('how.code')} hint={t(native ? 'checkIn.scanQrHint' : 'how.codeBrowser')} icon={<QrCode aria-hidden />} />
      {native && live && <ActionBar><Button disabled={busy} onClick={onCode} data-testid="player-scan-qr-btn"><QrCode className="h-5 w-5" aria-hidden /> {busy ? t('checkIn.scanning') : t('checkIn.scanQr')}</Button></ActionBar>}
    </>
  }
  if (!view.nfcLinked) return <How title={t('base.noNfc')} />
  return <>
    <How title={t('how.tag')} hint={native ? t('how.tagHint') : t('how.tagBrowser')} icon={<Nfc aria-hidden />}>
      {!native && <div className="mt-5 flex flex-wrap justify-center gap-2">
        <a href={appStoreUrl()} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline', size: 'lg', className: 'bg-card px-4' })}>App Store</a>
        <a href={GOOGLE_PLAY_URL} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'outline', size: 'lg', className: 'bg-card px-4' })}>Google Play</a>
      </div>}
    </How>
    {native && live && <ActionBar><Button disabled={busy} onClick={onTag} data-testid="player-tap-nfc-btn"><Nfc className="h-5 w-5" aria-hidden /> {busy ? t('checkIn.scanning') : t('checkIn.tapTag')}</Button></ActionBar>}
  </>
}

function How({ title, hint, icon, children }: { title: string; hint?: string; icon?: ReactNode; children?: ReactNode }) {
  return (
    <div className={howClass}>
      {icon}
      <p className="mt-4 text-balance font-display text-2xl font-bold leading-tight">{title}</p>
      {hint && <p className="mt-2 max-w-sm text-lg text-muted-foreground">{hint}</p>}
      {children}
    </div>
  )
}

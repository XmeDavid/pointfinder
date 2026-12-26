import { useTranslation } from 'react-i18next'
import { MapPin } from 'lucide-react'
import { autoAccepts, distanceM, insideWideRing } from '@pointfinder/game-core'
import { Button } from '@/components'
import { isNative } from '@/platform'
import { useLocationStore } from '@/app/player/locationStore'
import { openLocationSettings } from '@/platform/geolocation'
import { ActionBar } from './Screen'

/** Readable at arm's length, in the middle of the free space above the main action. */
export const howClass = 'flex flex-col items-center py-8 text-center max-md:my-auto [&>svg]:size-16 [&>svg]:text-primary'

type PanelState = 'locating' | 'denied' | 'unavailable' | 'far' | 'near' | 'arrived'

/**
 * Honest live feedback for a base that unlocks by position. The detector does the
 * actual check-in; this panel exists so waiting never feels broken, and it carries
 * the dwell-gated claim for the case where GPS never converges.
 */
export function LocationCheckInPanel({ baseId, base, onClaim, claimable, busy }: {
  baseId: string
  base: { lat: number; lng: number; radiusM: number }
  onClaim: () => void
  claimable: boolean
  busy: boolean
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const fix = useLocationStore((s) => s.fix)
  const status = useLocationStore((s) => s.status)

  let state: PanelState = 'locating'
  if (status === 'denied') state = 'denied'
  else if (status === 'unavailable' && !fix) state = 'unavailable'
  else if (fix) {
    if (autoAccepts(fix, base, base.radiusM).ok) state = 'arrived'
    else state = insideWideRing(fix, base, base.radiusM) ? 'near' : 'far'
  }

  const message =
    state === 'locating' ? t('location.locating')
      : state === 'denied' ? t('location.denied')
        : state === 'unavailable' ? t('location.unavailable')
          : state === 'arrived' ? t('location.arrived')
            : state === 'near' ? t('location.near', { accuracy: Math.round(fix!.accuracy) })
              : t('location.far', { meters: Math.round(distanceM(fix!, base)) })

  return (
    <div className={howClass} data-testid="player-location-panel" data-base-id={baseId}>
      <MapPin aria-hidden />
      <p className="mt-4 text-balance font-display text-2xl font-bold leading-tight" role="status">{message}</p>
      <p className="mt-2 max-w-sm text-lg text-muted-foreground">{state === 'arrived' ? t('how.checkingIn') : t(claimable ? 'how.claim' : 'checkIn.imHereHint')}</p>
      {state === 'denied' && isNative() && <Button type="button" variant="outline" size="lg" className="mt-3 bg-card px-4" onClick={() => void openLocationSettings()}>{t('location.openSettings')}</Button>}
      <ActionBar><Button disabled={!claimable || busy} onClick={onClaim} data-testid="player-im-here-btn">{t('checkIn.imHere')}</Button></ActionBar>
    </div>
  )
}

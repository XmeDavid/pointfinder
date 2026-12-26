import { useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Info, X } from 'lucide-react'
import { BasePin, Button } from '@/components'
import type { MapCredit } from '@/components/map/tileSources'
import { openExternal } from '@/platform/navigation'
import { isNative } from '@/platform/runtime'

const statuses = ['not_visited', 'checked_in', 'submitted', 'completed', 'rejected'] as const

/** The app has no browser tabs of its own, so there the link opens in the phone's browser. */
function openCredit(event: MouseEvent, url: string) {
  if (!isNative()) return
  event.preventDefault()
  void openExternal(url).catch(() => {})
}

/** What the pins mean and who drew the map, one tap away. It never opens by itself: the map comes first. */
export function MapLegend({ credits }: { credits: MapCredit[] }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const [open, setOpen] = useState(false)
  return (
    <div data-tour="player-legend" className="pointer-events-auto min-w-0">
      {open ? (
        <div className="flex items-start gap-1 rounded-lg border border-border bg-card py-1 pl-3 pr-1 shadow-overlay">
          <div className="min-w-0 flex-1 py-1.5">
            <ul className="grid grid-cols-[auto_auto] gap-x-3 gap-y-1 text-sm" aria-label={t('map.legend')}>
              {statuses.map((s) => <li key={s} className="flex items-center gap-1.5 whitespace-nowrap"><BasePin state={s} size="sm" />{t(`status.${s}`)}</li>)}
            </ul>
            <p className="mt-1.5 flex flex-wrap gap-x-2 border-t border-border pt-1.5 text-xs text-muted-foreground" data-testid="map-credits">
              {credits.map(({ name, url }) => (
                <a key={name} href={url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline focus-visible:underline" onClick={(event) => openCredit(event, url)}>© {name}</a>
              ))}
            </p>
          </div>
          <Button variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label={t('map.hideLegend')} onClick={() => setOpen(false)}><X size={18} /></Button>
        </div>
      ) : (
        <Button variant="outline" size="lg" className="bg-card px-3 shadow-overlay" aria-expanded={false} onClick={() => setOpen(true)}><Info size={16} aria-hidden />{t('map.legend')}</Button>
      )}
    </div>
  )
}

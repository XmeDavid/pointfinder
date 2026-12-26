import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Marker, type MapRef } from 'react-map-gl/maplibre'
import { BasePin, basePinStateOf } from '@/components'
import type { OpenEntry } from '@/features/player/logbook'
import { layoutPins, type PinLook } from '@/features/player/pinLayout'

/** Pin height, and the room above it that brings a small pin up to a 44 px target. */
const BOX = { lg: [50, 0], md: [40, 4], sm: [30, 14] } as const

/** Names stay off pins and each other: the picked base always keeps its name, the next one comes second, the rest where there is room. */
// eslint-disable-next-line react-refresh/only-export-components
export function usePinLooks(map: RefObject<MapRef | null>, open: OpenEntry[], selected: string | null, next: string | null) {
  const ranked = useMemo(() => {
    const rank = (e: OpenEntry) => (e.baseId === selected ? 0 : e.baseId === next ? 1 : e.view.effectiveStatus === 'completed' ? 3 : 2)
    return [...open].sort((a, b) => rank(a) - rank(b))
  }, [open, selected, next])
  const [looks, setLooks] = useState<Record<string, PinLook>>({})
  const layout = useCallback(() => {
    const view = map.current
    if (!view) return
    const fresh = layoutPins(ranked.map((e) => ({ id: e.baseId, ...view.project([e.view.lng, e.view.lat]), label: pinLabel(e), selected: e.baseId === selected })))
    setLooks((old) => (JSON.stringify(old) === JSON.stringify(fresh) ? old : fresh))
  }, [map, ranked, selected])
  useEffect(() => {
    const frame = requestAnimationFrame(layout)
    return () => cancelAnimationFrame(frame)
  }, [layout])
  return { looks, layout }
}

const pinLabel = (e: OpenEntry) => (e.view.sequenceNumber && e.title ? `${e.view.sequenceNumber}. ${e.title}` : e.title)

export function PlayerPins({ open, selected, next, looks, onSelect }: {
  open: OpenEntry[]
  selected: string | null
  next: string | null
  looks: Record<string, PinLook>
  onSelect: (baseId: string) => void
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  return open.map((e) => {
    const look = looks[e.baseId] ?? 'named'
    const size = e.baseId === selected ? 'lg' : look === 'small' ? 'sm' : 'md'
    const [height, room] = BOX[size]
    const number = e.view.sequenceNumber
    return (
      <Marker key={e.baseId} longitude={e.view.lng} latitude={e.view.lat} anchor="top" offset={[0, -height - room]}
        style={{ zIndex: e.baseId === selected ? 3 : e.baseId === next ? 2 : look === 'small' ? 0 : 1 }}
        onClick={(ev) => { ev.originalEvent.stopPropagation(); onSelect(e.baseId) }}>
        <button type="button" data-tour="player-base" style={{ paddingTop: room }}
          className="flex min-h-11 min-w-11 justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-pressed={e.baseId === selected}
          aria-label={`${number ? `${t('baseOrder.baseNumber', { number, keyPrefix: '' })} · ` : ''}${e.title || t('next.unnamed')}: ${t(`status.${e.view.effectiveStatus}`)}`}>
          <BasePin state={basePinStateOf(e.view.effectiveStatus)} size={size} selected={e.baseId === selected}
            text={number && e.view.effectiveStatus === 'not_visited' ? String(number) : undefined}
            label={look === 'named' ? pinLabel(e) || undefined : undefined} />
        </button>
      </Marker>
    )
  })
}

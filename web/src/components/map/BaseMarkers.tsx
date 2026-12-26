import { memo, useMemo } from 'react'
import { Marker } from 'react-map-gl/maplibre'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { Base } from '@/types/base'
import type { BaseStatus } from '@/types'
import type { GameMode } from '@/stores/workspace'
import { BasePin, type BasePinProps } from './BasePin'
import { basePinStateOf, pinWidths, type BasePinState } from './basePinState'
import { liveBaseState, type BaseSummary } from './baseSummary'
import { isCrowded, visibleLabels, type AnchoredBox } from './mapLayout'
import { useMapView } from './useMapView'

interface BaseMarkersProps {
  bases: Base[]
  mode: GameMode
  selectedBaseId: string | null
  selectedStageId: string | null
  onBaseClick?: (baseId: string) => void
  /** When set, bases show this team's progress */
  impersonation?: Map<string, BaseStatus>
  /** Every team's progress together, for the live tally. */
  summary?: Map<string, BaseSummary>
  teamCount?: number
  closedStageIds?: Set<string>
  /** Team flags; names of bases give way to them. */
  avoid?: AnchoredBox[]
}

type PinLook = Pick<BasePinProps, 'state' | 'text' | 'progress' | 'waiting'>

/** Pins with a tally are larger, so the count can be read; a crowded map keeps only colour and ring. */
const pinSize = (selected: boolean, crowded: boolean, tally: boolean) =>
  selected ? 'lg' : crowded ? 'sm' : tally ? 'lg' : 'md'

/** In a live game the head shows the tally, so the place in the route moves to the name. */
const pinLabel = (base: Base, mode: GameMode) =>
  mode !== 'build' && base.sequenceNumber != null ? `${base.sequenceNumber} · ${base.name}` : base.name

/** Setup shows what is still missing, the live game how far the teams are, one team only its own way. */
function pinLook(base: Base, { mode, impersonation, summary, teamCount = 0, closedStageIds }: BaseMarkersProps): PinLook {
  const position = base.sequenceNumber != null ? String(base.sequenceNumber) : undefined
  if (mode === 'build') {
    const needsTag = (base.checkInMethod ?? 'NFC') === 'NFC' && !base.nfcLinked
    return { state: needsTag ? 'unlinked' : base.hidden ? 'hidden' : 'ready', text: position }
  }
  if (impersonation) return { state: basePinStateOf(impersonation.get(base.id) ?? 'not_visited') }
  const sum = summary?.get(base.id)
  return {
    state: liveBaseState({ hidden: base.hidden, closed: !!base.stageId && !!closedStageIds?.has(base.stageId), teams: teamCount, summary: sum }),
    ...(sum && teamCount > 0 ? { text: teamCount < 10 ? `${sum.done}/${teamCount}` : String(sum.done), progress: sum.done / teamCount, waiting: sum.waiting } : {}),
  }
}

export function BaseMarkers(props: BaseMarkersProps) {
  const { bases, mode, selectedBaseId, selectedStageId, onBaseClick, impersonation, summary, teamCount = 0, avoid } = props
  const { map, view } = useMapView()
  const placed = useMemo(() => bases.filter((b) => b.lat != null && b.lng != null), [bases])

  const { crowded, labels } = useMemo(() => {
    if (!map) return { crowded: false, labels: new Set(placed.map((b) => b.id)) }
    const points = placed.map((b) => map.project([b.lng, b.lat]))
    const crowded = isCrowded(points)
    const labels = visibleLabels(placed.map((base, i) => ({
      id: base.id, x: points[i].x, y: points[i].y,
      width: pinWidths[pinSize(base.id === selectedBaseId, crowded, !!summary?.has(base.id) && !impersonation)],
      label: pinLabel(base, mode),
      selected: base.id === selectedBaseId,
      priority: mode === 'build' ? 0 : summary?.get(base.id)?.waiting ?? 0,
    })), avoid?.map(({ lng, lat, x, y, w, h }) => {
      const at = map.project([lng, lat])
      return { x: at.x + x, y: at.y + y, w, h }
    }))
    return { crowded, labels }
    // `view` stands for the map's zoom and angle, which `map` itself does not show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, view, placed, selectedBaseId, mode, summary, impersonation, avoid])

  return (
    <>
      {placed.map((base) => {
        const selected = base.id === selectedBaseId
        const dimmed = selectedStageId != null && base.stageId !== selectedStageId
        return (
          <BaseMarker
            key={base.id}
            base={base}
            mode={mode}
            {...pinLook(base, props)}
            teams={impersonation ? 0 : teamCount}
            done={summary?.get(base.id)?.done ?? 0}
            selected={selected}
            dimmed={dimmed}
            small={crowded}
            labelled={labels.has(base.id)}
            onClick={onBaseClick}
          />
        )
      })}
    </>
  )
}

const stateKey: Record<BasePinState, string> = {
  not_visited: 'status.baseProgress.not_visited',
  checked_in: 'status.baseProgress.checked_in',
  submitted: 'status.baseProgress.submitted',
  completed: 'status.baseProgress.completed',
  rejected: 'status.baseProgress.rejected',
  ready: 'mapPage.ready',
  unlinked: 'status.nfc.missing',
  locked: 'status.stage.closed',
  hidden: 'bases.hiddenTag',
}

interface BaseMarkerProps extends PinLook {
  base: Base
  mode: GameMode
  teams: number
  done: number
  selected: boolean
  dimmed: boolean
  small: boolean
  labelled: boolean
  onClick?: (baseId: string) => void
}

const BaseMarker = memo(function BaseMarker({ base, mode, state, text, progress, waiting, teams, done, selected, dimmed, small, labelled, onClick }: BaseMarkerProps) {
  const { t } = useTranslation()
  const size = pinSize(selected, small, progress != null)
  const width = pinWidths[size]
  const position = base.sequenceNumber != null ? t('baseOrder.baseNumber', { number: base.sequenceNumber }) : null
  const name = [
    base.name,
    position,
    mode !== 'build' && teams > 0 && progress != null ? t('mapPage.teamsDone', { done, total: teams }) : t(stateKey[state]),
    waiting ? t('mapPage.waiting', { count: waiting }) : null,
  ].filter(Boolean).join(', ')
  return (
    <Marker
      longitude={base.lng}
      latitude={base.lat}
      anchor="bottom"
      style={{ zIndex: selected ? 4 : waiting ? 2 : 1 }}
      className="hover:!z-[5] focus-within:!z-[5]"
      onClick={(e) => {
        e.originalEvent.stopPropagation()
        onClick?.(base.id)
      }}
    >
      <button
        type="button"
        aria-label={name}
        aria-pressed={selected}
        className={cn(
          'group relative block cursor-pointer rounded-full outline-none before:absolute before:content-[""] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          small ? 'before:-inset-1' : 'before:-inset-x-1.5 before:-inset-y-0.5',
        )}
        style={{ width, height: width * 1.25 }}
        data-testid={`base-marker-${base.id}`}
        data-mode={mode}
        data-selected={selected || undefined}
        data-hidden={base.hidden || undefined}
        data-nfc={base.nfcLinked ? 'linked' : 'missing'}
        data-dimmed={dimmed || undefined}
        title={mode === 'build' ? base.name : undefined}
      >
        <BasePin
          state={state}
          text={small && !selected ? undefined : text}
          progress={progress}
          waiting={waiting}
          size={size}
          selected={selected}
          dimmed={dimmed && !selected}
          label={pinLabel(base, mode)}
          className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2"
          labelClassName={labelled ? undefined : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}
        />
      </button>
    </Marker>
  )
})

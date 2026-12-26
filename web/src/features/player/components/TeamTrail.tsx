import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { missingPreviousBase, type BaseRoute } from '@pointfinder/game-core'
import { BasePin, Trail, basePinStateOf, type TrailStop } from '@/components'
import { openEntries, type Logbook, type NextStop, type OpenEntry } from '@/features/player/logbook'
import { useBaseFacts } from './BaseCard'

/** Visited bases in the order the team reached them, then where to go now, then the rest. A set route keeps its order. */
function inWalkingOrder(open: OpenEntry[], next: string | undefined): OpenEntry[] {
  if (open.some((e) => typeof e.view.sequenceNumber === 'number')) return open
  const visited = open.filter((e) => e.view.effectiveStatus !== 'not_visited' && e.baseId !== next)
    .sort((a, b) => (a.view.checkedInAt ?? '~').localeCompare(b.view.checkedInAt ?? '~'))
  return [...visited, ...open.filter((e) => e.baseId === next), ...open.filter((e) => e.view.effectiveStatus === 'not_visited' && e.baseId !== next)]
}

/** The team's own trail: every base it can see, each one a way in. */
export function TeamTrail({ logbook, next, route, fix }: { logbook: Logbook; next?: NextStop | null; route?: BaseRoute; fix?: { lat: number; lng: number } | null }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const facts = useBaseFacts()
  const stops = inWalkingOrder(openEntries(logbook), next?.entry.baseId).map((e): TrailStop => {
    const status = e.view.effectiveStatus
    const current = e.baseId === next?.entry.baseId
    const number = e.view.sequenceNumber
    return {
      id: e.baseId,
      state: current ? 'current' : status !== 'not_visited' ? 'done' : route && missingPreviousBase(route, e.view) !== null ? 'locked' : 'todo',
      marker: <BasePin state={basePinStateOf(status)} size="sm" text={number && status === 'not_visited' ? String(number) : undefined} />,
      label: (
        <Link to={`/base/${encodeURIComponent(e.baseId)}`} className="-mx-2 -my-1.5 flex min-h-11 flex-col justify-center rounded-md px-2 py-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className={current ? 'font-display text-xl font-bold leading-tight text-foreground' : 'text-base font-semibold leading-snug text-foreground'}>{e.title || t('next.unnamed')}</span>
          <span className="text-sm font-normal text-muted-foreground">{facts(e, fix)}</span>
        </Link>
      ),
    }
  })
  return <Trail stops={stops} label={t('logbook.title')} stateLabels={{ done: t('trail.visited'), current: t('trail.next'), todo: t('trail.todo'), locked: t('logbook.locked') }} />
}

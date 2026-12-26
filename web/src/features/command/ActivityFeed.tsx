import { useState, useMemo, useCallback, type ReactNode } from 'react'
import { ArrowRightLeft, Check, Clock3, Download, Hand, Info, ListFilter, Nfc, RotateCcw, UserPlus, X, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { wideRingM } from '@pointfinder/game-core'
import { exportFile } from '@/lib/exportFile'
import { csvRow } from '@/lib/csv'
import { getApiErrorMessage } from '@/lib/api/errors'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/feedback/EmptyState'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { CheckInMethodIcon, CheckInVerificationBadge, activityEventLabelKey } from '@/components/status'
import { shortAge } from '@/components/status/shortAge'
import { useActivityFeed } from '@/hooks/queries/useMonitoring'
import { useBases } from '@/hooks/queries/useBases'
import { useGame } from '@/hooks/queries/useGames'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useTeams } from '@/hooks/queries/useTeams'
import { useReviewSubmission } from '@/hooks/mutations/useSubmissionMutations'
import { useNow } from '@/hooks/ui/useNow'
import { relativeTime } from '@/features/player/relativeTime'
import type { ActivityEvent } from '@/types'
import { resolveCheckInRadiusM } from '@/types/checkIn'

type EventType = ActivityEvent['type']

const allEventTypes: EventType[] = ['check_in', 'submission', 'approval', 'rejection', 'operator_override', 'team_join', 'team_switch']

const quiet = 'bg-muted text-foreground'
/** The same colours and icons as a base pin in that state; what is not a team's own step stays quiet. */
const eventLook: Record<EventType, { icon: LucideIcon; tone: string }> = {
  check_in: { icon: Nfc, tone: 'bg-info text-info-foreground' },
  submission: { icon: Clock3, tone: 'bg-warning text-warning-foreground' },
  approval: { icon: Check, tone: 'bg-success text-success-foreground' },
  rejection: { icon: RotateCcw, tone: 'bg-destructive text-destructive-foreground' },
  operator_override: { icon: Hand, tone: quiet },
  team_join: { icon: UserPlus, tone: quiet },
  team_switch: { icon: ArrowRightLeft, tone: quiet },
}

function EventCard({
  event,
  gameId,
  ringMeters,
}: {
  event: ActivityEvent
  gameId: string
  /** Wide-ring radius for this event's base, used by the claim summary. */
  ringMeters: number | null
}) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const { data: submissions } = useSubmissions(gameId)
  const reviewMutation = useReviewSubmission(gameId)

  const matchingPending = useMemo(() => {
    if (event.type !== 'submission' || !submissions) return null
    return submissions.find(
      (s) =>
        s.status === 'pending' &&
        s.teamId === event.teamId &&
        s.baseId === event.baseId &&
        s.challengeId === event.challengeId,
    )
  }, [submissions, event])

  // An installed app can be older than the server and meet an event it does not know.
  const { icon: Icon, tone } = eventLook[event.type] ?? { icon: Info, tone: quiet }
  const meta = event.type === 'check_in' ? event.metadata : null
  const claimed = meta?.verification === 'CLAIMED'
  const decide = (status: 'approved' | 'rejected') => reviewMutation.mutate({
    submissionId: matchingPending!.id,
    status,
    ...(status === 'approved' ? { points: matchingPending!.points } : {}),
  })

  return (
    <li data-testid="activity-event" className="flex gap-3 px-4 py-2">
      <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full', tone)} role="img" aria-label={t(activityEventLabelKey[event.type] ?? 'command.feed.title')}>
        <Icon size={14} strokeWidth={2.5} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug [overflow-wrap:anywhere]">{event.message}</p>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <time dateTime={event.timestamp}>{relativeTime(event.timestamp, now, i18n.language, t('command.feed.justNow'))}</time>
          {meta?.method && (
            <CheckInMethodIcon
              method={meta.method}
              className="h-3.5 w-3.5 shrink-0"
              data-testid={`activity-method-${event.id}`}
            />
          )}
          {meta?.verification && meta.verification !== 'VERIFIED' && (
            <CheckInVerificationBadge
              verification={meta.verification}
              size="sm"
              data-testid={claimed ? 'activity-claimed-badge' : undefined}
            />
          )}
        </div>
        {claimed && typeof meta?.teammatesTotal === 'number' && ringMeters !== null && (
          <p data-testid={`activity-teammates-${event.id}`} className="mt-0.5 text-xs text-warning">
            {t('checkIn.teammatesInRing', {
              inside: meta.teammatesInRing ?? 0,
              total: meta.teammatesTotal,
              meters: ringMeters,
            })}
          </p>
        )}
        {matchingPending && !reviewMutation.isSuccess && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={reviewMutation.isPending} data-testid="inline-approve" onClick={() => decide('approved')} className="h-11 text-success md:h-8 md:px-2 md:text-xs">
              <Check size={14} aria-hidden />
              {t('submissions.approve')}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={reviewMutation.isPending} data-testid="inline-reject" onClick={() => decide('rejected')} className="h-11 text-destructive md:h-8 md:px-2 md:text-xs">
              <X size={14} aria-hidden />
              {t('submissions.reject')}
            </Button>
          </div>
        )}
        {reviewMutation.isError && <p role="alert" className="mt-1 text-xs text-destructive">{getApiErrorMessage(reviewMutation.error, t('common.serverError'))}</p>}
      </div>
    </li>
  )
}

export function ActivityFeed({ gameId, onCollapse }: { gameId: string; onCollapse?: () => void }) {
  const { t, i18n } = useTranslation()
  const { data: events = [] } = useActivityFeed(gameId)
  const { data: teams = [] } = useTeams(gameId)
  const { data: bases = [] } = useBases(gameId)
  const { data: game } = useGame(gameId)

  // The server accepts a claim inside max(3 * radius, 50) m; mirror it here so
  // the operator sees the same number the player was judged against.
  const ringByBaseId = useMemo(() => {
    const map = new Map<string, number>()
    for (const base of bases) {
      if (base.checkInMethod !== 'LOCATION') continue
      const radius = resolveCheckInRadiusM(base.checkInRadiusM, game?.defaultCheckInRadiusM)
      map.set(base.id, Math.round(wideRingM(radius)))
    }
    return map
  }, [bases, game?.defaultCheckInRadiusM])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [typeFilter, setTypeFilter] = useState<Set<EventType>>(new Set())
  const [teamFilter, setTeamFilter] = useState<string | null>(null)
  const [timeFilter, setTimeFilter] = useState<number>(0)

  const filteredEvents = useMemo(() => {
    return events.filter((evt) => {
      if (typeFilter.size > 0 && !typeFilter.has(evt.type)) return false
      if (teamFilter && evt.teamId !== teamFilter) return false
      if (timeFilter > 0) {
        // eslint-disable-next-line react-hooks/purity
        const cutoff = Date.now() - timeFilter * 60 * 1000
        if (new Date(evt.timestamp).getTime() < cutoff) return false
      }
      return true
    })
  }, [events, typeFilter, teamFilter, timeFilter])

  const toggleType = useCallback((type: EventType) => {
    setTypeFilter((prev) => {
      const next = new Set(prev)
      if (next.has(type)) {
        next.delete(type)
      } else {
        next.add(type)
      }
      return next
    })
  }, [])

  const exportCsv = useCallback(() => {
    const header = 'timestamp,type,team,message\n'
    const rows = filteredEvents
      .map((e) => {
        const team = teams.find((t) => t.id === e.teamId)
        return csvRow([e.timestamp, e.type, team?.name ?? '', e.message])
      })
      .join('\n')
    const blob = new Blob([header + rows], { type: 'text/csv' })
    void exportFile(blob, 'activity-log.csv')
  }, [filteredEvents, teams])

  const filtered = typeFilter.size > 0 || !!teamFilter || timeFilter > 0
  const headerButton = 'grid h-11 w-11 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8'

  return (
    <section data-testid="activity-feed" aria-labelledby="activity-title" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 py-1 pl-4 pr-2">
        <h2 id="activity-title" className="flex-1 font-display text-base font-bold">{t('command.feed.title')}</h2>
        <button
          type="button"
          data-testid="activity-filters-toggle"
          aria-expanded={filtersOpen}
          aria-label={t('command.feed.filter')}
          title={t('command.feed.filter')}
          onClick={() => setFiltersOpen(!filtersOpen)}
          className={cn(headerButton, filtered && 'bg-primary/10 text-primary')}
        >
          <ListFilter size={16} aria-hidden />
        </button>
        <button type="button" data-testid="export-csv" aria-label={t('results.exportCsv')} title={t('results.exportCsv')} onClick={exportCsv} className={headerButton}>
          <Download size={16} aria-hidden />
        </button>
        {onCollapse && (
          <button type="button" data-testid="activity-feed-collapse" aria-label={t('common.close')} onClick={onCollapse} className={headerButton}>
            <X size={18} aria-hidden />
          </button>
        )}
      </div>

      {filtersOpen && (
        <div className="shrink-0 space-y-2 border-b border-border px-4 pb-3" role="group" aria-label={t('command.feed.filter')}>
          <div className="flex flex-wrap gap-1.5">
            <Choice testId="filter-all" pressed={typeFilter.size === 0} onClick={() => setTypeFilter(new Set())}>{t('review.filters.all')}</Choice>
            {allEventTypes.map((type) => (
              <Choice key={type} testId={`filter-${type}`} pressed={typeFilter.has(type)} onClick={() => toggleType(type)}>{t(activityEventLabelKey[type])}</Choice>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <Select data-testid="team-filter" aria-label={t('command.rescue.teamLabel')} value={teamFilter ?? ''} onChange={(e) => setTeamFilter(e.target.value || null)} className="min-w-0 flex-1">
              <option value="">{t('command.feed.allTeams')}</option>
              {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </Select>
            {([['all', 0], ['30m', 30], ['1h', 60]] as const).map(([id, minutes]) => (
              <Choice key={id} testId={`time-filter-${id}`} pressed={timeFilter === minutes} onClick={() => setTimeFilter(minutes)}>
                {minutes ? shortAge(minutes * 60_000, i18n.language) : t('command.feed.anyTime')}
              </Choice>
            ))}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {filteredEvents.length === 0 ? (
          <EmptyState
            data-testid="empty-activity"
            density="compact"
            title={t(filtered ? 'command.feed.emptyFilter' : 'command.feed.empty')}
          />
        ) : (
          <ul>
            {filteredEvents.map((event) => (
              <EventCard
                key={event.id}
                event={event}
                gameId={gameId}
                ringMeters={event.baseId ? (ringByBaseId.get(event.baseId) ?? null) : null}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function Choice({ testId, pressed, onClick, children }: { testId: string; pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" data-testid={testId} aria-pressed={pressed} onClick={onClick} className={cn(
      'min-h-11 cursor-pointer whitespace-nowrap rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-7 md:px-2.5',
      pressed ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
    )}>
      {children}
    </button>
  )
}

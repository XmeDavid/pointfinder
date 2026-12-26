import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { useLeaderboard, useProgress } from '@/hooks/queries/useMonitoring'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useBases } from '@/hooks/queries/useBases'
import { useStages } from '@/hooks/queries/useStages'
import { cn } from '@/lib/utils'
import { BasePin } from '@/components/map/BasePin'
import { EmptyState } from '@/components/feedback/EmptyState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { ErrorState } from '@/components/feedback/ErrorState'
import type { Base } from '@/types'
import { rankStandings } from './rankStandings'
import { cell, head, number, row, table } from './table'

interface Props {
  gameId: string
}

export default function TeamBreakdown({ gameId }: Props) {
  const { t } = useTranslation()
  const { data: leaderboard, isError, refetch } = useLeaderboard(gameId)
  const { data: challenges } = useChallenges(gameId)
  const [open, setOpen] = useState<Set<string>>(new Set())

  if (!leaderboard) {
    if (isError) return <ErrorState title={t('common.error')} onRetry={() => void refetch()} retryLabel={t('common.retry')} />
    return <LoadingState label={t('common.loading')} />
  }
  if (leaderboard.length === 0) {
    return <EmptyState density="compact" title={t('results.noBreakdown')} description={t('results.noStandingsHint')} />
  }

  const toggle = (teamId: string) => setOpen((prev) => {
    const next = new Set(prev)
    if (!next.delete(teamId)) next.add(teamId)
    return next
  })

  return (
    <ul data-testid="team-breakdown" className="border-t border-foreground/30">
      {rankStandings(leaderboard).map((entry) => {
        const expanded = open.has(entry.teamId)
        return (
          <li key={entry.teamId} className="border-b border-border">
            <button type="button" onClick={() => toggle(entry.teamId)} aria-expanded={expanded} className="flex min-h-13 w-full cursor-pointer items-center gap-2.5 px-2 py-2 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
              <span className="min-w-0 flex-1 font-display text-base font-bold [overflow-wrap:anywhere]">{entry.teamName}</span>
              <span className="text-sm tabular-nums text-muted-foreground">{entry.completedChallenges}{challenges?.length ? ` / ${challenges.length}` : ''}</span>
              <span className="min-w-20 text-right font-display text-xl font-bold tabular-nums">{entry.points} <span className="font-sans text-xs font-normal text-muted-foreground">{t('common.pts')}</span></span>
              <ChevronDown size={18} aria-hidden className={cn('shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', expanded && 'rotate-180')} />
            </button>
            {expanded && <TeamBases gameId={gameId} teamId={entry.teamId} />}
          </li>
        )
      })}
    </ul>
  )
}

/** What one team did at every base, stage by stage. */
function TeamBases({ gameId, teamId }: { gameId: string; teamId: string }) {
  const { t, i18n } = useTranslation()
  const { data: submissions = [] } = useSubmissions(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: bases = [] } = useBases(gameId)
  const { data: stages = [] } = useStages(gameId)
  const { data: progress = [] } = useProgress(gameId)

  const inStages = [...stages].sort((a, b) => a.orderIndex - b.orderIndex)
    .map((stage) => ({ id: stage.id, name: stage.name, bases: bases.filter((base) => base.stageId === stage.id) }))
  const unstaged = bases.filter((base) => !stages.some((stage) => stage.id === base.stageId))
  const groups = [...inStages, { id: 'none', name: t('results.unstaged'), bases: unstaged }].filter((group) => group.bases.length > 0)

  const renderBase = (base: Base) => {
    const approved = submissions.filter((s) => s.teamId === teamId && s.baseId === base.id && (s.status === 'approved' || s.status === 'correct'))
    const points = approved.reduce((sum, s) => sum + (s.points ?? 0), 0)
    const challenge = challenges.find((c) => c.id === approved[0]?.challengeId)?.title
    const status = progress.find((p) => p.teamId === teamId && p.baseId === base.id)?.status ?? (approved.length ? 'completed' : 'not_visited')
    return (
      <tr key={base.id} className={row}>
        <th scope="row" className={cell}>
          <span className="flex items-center gap-2.5">
            <BasePin state={status} size="sm" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block font-medium">{base.name}</span>
              <span className="sr-only">{t(`status.baseProgress.${status}`)}</span>
              {challenge && <span className="block text-xs text-muted-foreground sm:hidden">{challenge}</span>}
            </span>
          </span>
        </th>
        <td className={cn(cell, 'hidden text-muted-foreground sm:table-cell')}>{challenge ?? '—'}</td>
        <td className={cn(cell, number, 'text-muted-foreground')}>
          {approved[0] ? new Date(approved[0].submittedAt).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) : '—'}
        </td>
        <td className={cn(cell, number, 'font-display text-base font-bold')}>{points > 0 ? points : '—'}</td>
      </tr>
    )
  }

  return (
    <div className="space-y-4 pb-5 md:pl-6">
      {groups.map((group) => (
        <section key={group.id}>
          {inStages.length > 0 && <h4 className="px-2 pt-2 font-display text-sm font-bold">{group.name}</h4>}
          <table className={cn(table, 'table-fixed')}>
            <thead>
              <tr>
                <th scope="col" className={head}>{t('common.base')}</th>
                <th scope="col" className={cn(head, 'hidden sm:table-cell')}>{t('common.challenge')}</th>
                <th scope="col" className={cn(head, 'w-24 text-right')}>{t('mapPage.submitted')}</th>
                <th scope="col" className={cn(head, 'w-16 text-right')}>{t('common.points_label')}</th>
              </tr>
            </thead>
            <tbody>{group.bases.map(renderBase)}</tbody>
          </table>
        </section>
      ))}
    </div>
  )
}

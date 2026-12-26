import { useTranslation } from 'react-i18next'
import { useProgress } from '@/hooks/queries/useMonitoring'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useBases } from '@/hooks/queries/useBases'
import { useTeams } from '@/hooks/queries/useTeams'
import { AnswerTypeBadge } from '@/components/status'
import { ResultsStat, ResultsSummary } from '@/components/results/ResultsSummary'
import { EmptyState } from '@/components/feedback/EmptyState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { cn } from '@/lib/utils'
import { cell, head, number, row, table } from './table'

interface Props {
  gameId: string
}

export default function GameStatistics({ gameId }: Props) {
  const { t, i18n } = useTranslation()
  const submissionsQuery = useSubmissions(gameId)
  const challengesQuery = useChallenges(gameId)
  const basesQuery = useBases(gameId)
  const teamsQuery = useTeams(gameId)
  const progressQuery = useProgress(gameId)
  const failed = [submissionsQuery, challengesQuery, basesQuery, teamsQuery, progressQuery]
    .find(query => !query.data && query.isError)
  if (failed) return <ErrorState title={t('common.error')} onRetry={() => void failed.refetch()} retryLabel={t('common.retry')} />

  const { data: submissions } = submissionsQuery
  const { data: challenges } = challengesQuery
  const { data: bases } = basesQuery
  const { data: teams } = teamsQuery
  const { data: progress } = progressQuery
  if (!submissions || !challenges || !bases || !teams || !progress) return <LoadingState label={t('common.loading')} />

  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' })
  const rate = (count: number, total: number) => total ? percent.format(count / total) : '—'
  const teamIds = new Set(teams.map(team => team.id))

  // Summary stats
  const approvedCount = submissions.filter(
    (s) => s.status === 'approved' || s.status === 'correct',
  ).length
  const rejectedCount = submissions.filter((s) => s.status === 'rejected').length
  const pendingCount = submissions.filter((s) => s.status === 'pending').length
  const reviewedCount = approvedCount + rejectedCount

  // Per-challenge stats
  const challengeStats = challenges.map(challenge => {
    const approved = submissions.filter(sub => sub.challengeId === challenge.id && (sub.status === 'approved' || sub.status === 'correct'))
    const completed = new Set(approved.map(sub => sub.teamId).filter(teamId => teamIds.has(teamId)))
    const scores = approved.flatMap(sub => sub.points == null ? [] : [sub.points])
    return {
      challenge,
      completionRate: rate(completed.size, teamIds.size),
      avgPoints: scores.length ? Math.round(scores.reduce((sum, points) => sum + points, 0) / scores.length) : '—',
    }
  })

  // Per-base stats
  const visitorsByBase = new Map<string, Set<string>>()
  for (const { baseId, teamId, checkedInAt } of progress) {
    if (!checkedInAt || !teamIds.has(teamId)) continue
    const visitors = visitorsByBase.get(baseId) ?? new Set<string>()
    visitors.add(teamId)
    visitorsByBase.set(baseId, visitors)
  }
  const baseStats = bases.map(base => ({
    base,
    visitRate: rate(visitorsByBase.get(base.id)?.size ?? 0, teamIds.size),
    challengeCount: new Set(submissions.filter(sub => sub.baseId === base.id).map(sub => sub.challengeId)).size,
  }))

  return (
    <div className="space-y-8" data-testid="game-statistics">
      <ResultsSummary className="grid-cols-3 lg:grid-cols-3">
        <ResultsStat label={t('review.title')} value={submissions.length} />
        <ResultsStat label={t('results.approvalRate')} value={rate(approvedCount, reviewedCount)} tone="success" />
        <ResultsStat label={t('review.filters.pending')} value={pendingCount} tone={pendingCount > 0 ? 'pending' : 'default'} />
      </ResultsSummary>

      {challengeStats.length === 0 && baseStats.length === 0 && (
        <EmptyState density="compact" title={t('results.noStatistics')} description={t('results.noStatisticsHint')} />
      )}

      {challengeStats.length > 0 && (
        <section aria-labelledby="stats-challenges">
          <h3 id="stats-challenges" className="font-display text-lg font-bold">{t('results.byChallenge')}</h3>
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={head}>{t('common.challenge')}</th>
                <th scope="col" className={cn(head, 'hidden sm:table-cell')}>{t('challenges.listView.colType')}</th>
                <th scope="col" className={cn(head, 'text-right')}>{t('results.completion')}</th>
                <th scope="col" className={cn(head, 'text-right')}>{t('results.avgPoints')}</th>
              </tr>
            </thead>
            <tbody>
              {challengeStats.map(({ challenge, completionRate, avgPoints }) => (
                <tr key={challenge.id} className={row}>
                  <th scope="row" className={cn(cell, 'font-medium [overflow-wrap:anywhere]')}>{challenge.title}</th>
                  <td className={cn(cell, 'hidden sm:table-cell')}><AnswerTypeBadge answerType={challenge.answerType} /></td>
                  <td className={cn(cell, number)}>{completionRate}</td>
                  <td className={cn(cell, number)}>{avgPoints}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {baseStats.length > 0 && (
        <section aria-labelledby="stats-bases">
          <h3 id="stats-bases" className="font-display text-lg font-bold">{t('results.byBase')}</h3>
          <table className={table}>
            <thead>
              <tr>
                <th scope="col" className={head}>{t('common.base')}</th>
                <th scope="col" className={cn(head, 'text-right')}>{t('results.teamsCheckedIn')}</th>
                <th scope="col" className={cn(head, 'text-right')}>{t('results.challengesAttempted')}</th>
              </tr>
            </thead>
            <tbody>
              {baseStats.map(({ base, visitRate, challengeCount }) => (
                <tr key={base.id} className={row}>
                  <th scope="row" className={cn(cell, 'font-medium [overflow-wrap:anywhere]')}>{base.name}</th>
                  <td className={cn(cell, number)}>{visitRate}</td>
                  <td className={cn(cell, number)}>{challengeCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}

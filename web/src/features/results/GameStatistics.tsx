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
      {/* Summary stat cards */}
      <ResultsSummary className="lg:grid-cols-3">
        <ResultsStat label={t('common.totalSubmissions')} value={submissions.length} />
        <ResultsStat label={t('results.approvalRate')} value={rate(approvedCount, reviewedCount)} tone="success" />
        <ResultsStat label={t('results.pendingReviews')} value={pendingCount} tone={pendingCount > 0 ? 'pending' : 'default'} />
      </ResultsSummary>

      {challengeStats.length === 0 && baseStats.length === 0 && (
        <EmptyState density="compact" title={t('results.noStatistics')} description={t('results.noStatisticsHint')} />
      )}

      {/* Per-challenge table */}
      {challengeStats.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-3">
            {t('results.byChallenge')}
          </h3>
          <div className="space-y-1">
            <div className="flex items-center gap-3 px-4 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              <span className="flex-1">{t('common.challenge')}</span>
              <span className="w-20">{t('challenges.listView.colType')}</span>
              <span className="w-28 text-right">{t('results.completion')}</span>
              <span className="w-24 text-right">{t('results.avgPoints')}</span>
            </div>
            {challengeStats.map(({ challenge, completionRate, avgPoints }) => (
              <div
                key={challenge.id}
                className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-secondary/50"
              >
                <span className="flex-1 text-sm text-muted-foreground truncate">
                  {challenge.title}
                </span>
                <span className="w-20">
                  <AnswerTypeBadge answerType={challenge.answerType} />
                </span>
                <span className="w-28 text-right text-sm text-muted-foreground">
                  {completionRate}
                </span>
                <span className="w-24 text-right text-sm text-muted-foreground">
                  {avgPoints}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-base table */}
      {baseStats.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-3">{t('results.byBase')}</h3>
          <div className="space-y-1">
            <div className="flex items-center gap-3 px-4 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
              <span className="flex-1">{t('common.base')}</span>
              <span className="w-28 text-right">{t('results.teamsCheckedIn')}</span>
              <span className="w-28 text-right">{t('results.challengesAttempted')}</span>
            </div>
            {baseStats.map(({ base, visitRate, challengeCount }) => (
              <div
                key={base.id}
                className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-secondary/50"
              >
                <span className="flex-1 text-sm text-muted-foreground truncate">
                  {base.name}
                </span>
                <span className="w-28 text-right text-sm text-muted-foreground">
                  {visitRate}
                </span>
                <span className="w-28 text-right text-sm text-muted-foreground">
                  {challengeCount}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

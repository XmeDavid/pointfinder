import { useTranslation } from 'react-i18next'
import { useLeaderboard } from '@/hooks/queries/useMonitoring'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/feedback/EmptyState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { rankStandings } from './rankStandings'

interface Props {
  gameId: string
}

export default function Standings({ gameId }: Props) {
  const { t } = useTranslation()
  const { data: leaderboard, isError, refetch } = useLeaderboard(gameId)
  const { data: challenges } = useChallenges(gameId)

  const rankBorder = (rank: number): string => {
    if (rank === 1) return 'border-l-4 border-[var(--pf-dataColor-yellow)]'
    if (rank === 2) return 'border-l-4 border-[var(--pf-dataColor-rankSilver)]'
    if (rank === 3) return 'border-l-4 border-[var(--pf-dataColor-rankBronze)]'
    return 'border-l-4 border-transparent'
  }

  if (!leaderboard) {
    if (isError) return <ErrorState title={t('common.error')} onRetry={() => void refetch()} retryLabel={t('common.retry')} />
    return <LoadingState label={t('common.loading')} />
  }

  if (leaderboard.length === 0) {
    return <EmptyState density="compact" title={t('results.noStandings')} description={t('results.noStandingsHint')} />
  }

  const rankedTeams = rankStandings(leaderboard).map(entry => ({
    ...entry,
    completionPct: challenges?.length ? Math.round(entry.completedChallenges / challenges.length * 100) : null,
  }))

  return (
    <div className="space-y-2" data-testid="standings">
      <p className="text-sm text-muted-foreground">{t('results.provisionalHint')}</p>
      {/* Header */}
      <div className="flex items-center gap-4 px-4 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wider">
        <span className="w-10">{t('results.rank')}</span>
        <span className="flex-1">{t('common.team')}</span>
        <span className="w-20 text-right">{t('results.score')}</span>
        <span className="w-28 text-right">{t('results.completion')}</span>
        <span className="w-24 text-right">{t('nav.challenges')}</span>
      </div>

      {/* Team rows */}
      {rankedTeams.map((entry, index) => (
        <div
          key={entry.teamId}
          data-testid={`standing-row-${index + 1}`}
          className={cn(
            'bg-secondary/50 rounded-lg px-4 py-3 mb-2 flex items-center gap-4',
            rankBorder(entry.rank),
          )}
        >
          {/* Rank */}
          <span className="w-10 text-sm font-bold text-muted-foreground">
            #{entry.rank}
          </span>

          {/* Team name with color dot */}
          <div className="flex-1 flex items-center gap-2">
            <span
              className="w-3 h-3 rounded-full flex-shrink-0"
              style={{ backgroundColor: entry.color }}
            />
            <span className="text-sm font-medium">{entry.teamName}</span>
          </div>

          {/* Score */}
          <span className="w-20 text-right text-sm font-bold">
            {entry.points}
          </span>

          {/* Completion */}
          <div className="w-28 flex items-center justify-end gap-2">
            <div className="w-16 h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${entry.completionPct ?? 0}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground w-8 text-right">
              {entry.completionPct != null ? `${entry.completionPct}%` : '—'}
            </span>
          </div>

          {/* Challenges completed */}
          <span className="w-24 text-right text-sm text-muted-foreground">
            {entry.completedChallenges}
          </span>
        </div>
      ))}
    </div>
  )
}

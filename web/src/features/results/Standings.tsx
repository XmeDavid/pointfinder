import { useTranslation } from 'react-i18next'
import { useLeaderboard } from '@/hooks/queries/useMonitoring'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/feedback/EmptyState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { rankStandings } from './rankStandings'
import { cell, head, number, row, table } from './table'

interface Props {
  gameId: string
}

export default function Standings({ gameId }: Props) {
  const { t, i18n } = useTranslation()
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' })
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

  const total = challenges?.length

  return (
    <div data-testid="standings" className="space-y-3">
      <p className="text-sm text-muted-foreground">{t('results.provisionalHint')}</p>
      <table className={table}>
        <thead>
          <tr>
            <th scope="col" className={cn(head, 'w-12 pl-3')}>{t('results.rank')}</th>
            <th scope="col" className={head}>{t('common.team')}</th>
            <th scope="col" className={cn(head, number)}>{t('nav.challenges')}</th>
            <th scope="col" className={cn(head, number, 'hidden sm:table-cell')}>{t('results.completion')}</th>
            <th scope="col" className={cn(head, number)}>{t('results.score')}</th>
          </tr>
        </thead>
        <tbody>
          {rankStandings(leaderboard).map((entry, index) => (
            <tr key={entry.teamId} data-testid={`standing-row-${index + 1}`} className={cn(row, rankBorder(entry.rank))}>
              <td className={cn(cell, 'pl-3 font-display text-lg font-bold tabular-nums')}>#{entry.rank}</td>
              <th scope="row" className={cell}>
                <span className="flex items-center gap-2.5">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span className="font-display text-base font-bold [overflow-wrap:anywhere]">{entry.teamName}</span>
                </span>
              </th>
              <td className={cn(cell, number, 'text-muted-foreground')}>{entry.completedChallenges}{total ? ` / ${total}` : ''}</td>
              <td className={cn(cell, number, 'hidden text-muted-foreground sm:table-cell')}>{total ? percent.format(entry.completedChallenges / total) : '—'}</td>
              <td className={cn(cell, number, 'font-display text-xl font-bold')}>{entry.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

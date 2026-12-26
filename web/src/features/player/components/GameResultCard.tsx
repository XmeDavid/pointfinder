import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useServices } from '@/app/player/services'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { Button, buttonVariants } from '@/components/ui/button'

/** The team's finalized result belongs to every member; game points stay in the game. */
export function GameResultCard({ gameId, stateVersion }: { gameId: string; stateVersion: number }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const { client } = useServices()
  const reward = useQuery({
    queryKey: ['player-reward', gameId, stateVersion],
    queryFn: () => client.api.player.reward(gameId),
    refetchInterval: query => query.state.data?.state === 'pending' ? 3000 : false,
  })
  const result = reward.data
  return <SurfacePanel padding="lg" className="rounded-xl text-center" data-testid="player-game-result">
    {reward.isError ? <div role="alert" className="flex flex-col items-center gap-2 text-base">{t('resultUnavailable')}<Button variant="outline" size="lg" className="bg-card" onClick={()=>void reward.refetch()}>{t('retry')}</Button></div>
      : !result || result.state === 'pending' ? <p className="text-base text-muted-foreground" role="status">{t('resultPending')}</p>
      : result.state === 'invalidated' ? <p className="text-base text-muted-foreground">{t('resultReset')}</p>
      : <>
        <div className="flex flex-wrap items-baseline justify-center gap-x-4 gap-y-1 font-display"><strong className="text-4xl font-bold">+{result.xp} XP</strong>{result.placement?.placement != null && <span className="text-xl font-semibold text-muted-foreground">{t(result.placement.tied ? 'placementTied' : 'placement', {place:result.placement.placement,total:result.placement.teams})}</span>}</div>
        <p className="mt-2 text-base text-muted-foreground">{t(result.placement?.completed ? 'teamCompleted' : 'teamJourneyEnded')}</p>
        {!result.level && <Link to="/account" className={buttonVariants({ size: 'lg', className: 'mt-4 h-12 w-full text-base font-semibold' })}>{t('saveProgress')}</Link>}
      </>}
  </SurfacePanel>
}

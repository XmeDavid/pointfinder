import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import type { AccountMeResponse, PlayerAuthResponse } from '@pointfinder/api'
import { useAccountSession, useAuth, useServices } from '@/app/player/services'
import { getDeviceId } from '@/app/player/device'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { StatusBadge } from '@/components/status'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import apiClient from '@/lib/api/client'
import { useAuthStore } from '@/lib/auth/store'
import type { GameStatus } from '@/types'
import { TeamCodeField } from './TeamCodeField'

const tones = { live: 'success', setup: 'info', ended: 'muted' } as const

function PlayedGame({ name, team, status, busy, onOpen }: { name: string; team: string; status: GameStatus; busy?: boolean; onOpen: () => void }) {
  const { t } = useTranslation()
  return (
    <button type="button" onClick={onOpen} disabled={busy} className="flex min-h-20 w-full cursor-pointer items-center gap-4 px-4 py-4 text-left hover:bg-muted disabled:opacity-60 md:px-5">
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words font-display text-lg font-bold leading-tight">{name}</span>
        <span className="mt-1 block truncate text-sm text-muted-foreground">{t('experience.team', { name: team })}</span>
      </span>
      <StatusBadge tone={tones[status]} label={t(`experience.gameStatus.${status}`)} />
      <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

export function PlayingGames({ past }: { past: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const services = useServices()
  const account = useAccountSession()
  const player = useAuth()
  const authenticated = useAuthStore((s) => s.isAuthenticated)
  const userId = useAuthStore((s) => s.user?.id)
  const navigate = useNavigate()
  const [opening, setOpening] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const signedIn = account.kind === 'operator' || authenticated
  const query = useQuery({
    queryKey: ['account', account.kind === 'operator' ? account.userId : userId, 'participations'],
    queryFn: async () =>
      account.kind === 'operator' ? services.account.api.account.me() : (await apiClient.get<AccountMeResponse>('/account/me')).data,
    enabled: signedIn,
  })

  async function open(id: string) {
    setOpening(id)
    setFailed(false)
    try {
      const deviceId = await getDeviceId()
      const auth =
        account.kind === 'operator'
          ? await services.account.api.account.recover(id, deviceId)
          : (await apiClient.post<PlayerAuthResponse>(`/account/participations/${id}/recover`, { deviceId })).data
      await services.client.session.setPlayer(auth)
      navigate('/map')
    } catch {
      setFailed(true)
      setOpening(null)
    }
  }

  const nothing = past ? (
    <EmptyState scene="finished" title={t('noPastGames')} description={t('noPastGamesHint')} />
  ) : (
    <EmptyState scene="empty-play" title={t('noCurrentGames')} description={t('noCurrentGamesHint')} action={<TeamCodeField prominent className="mt-3 w-full max-w-sm text-left" />} />
  )

  if (!signedIn) {
    const shown = player.kind === 'player' && (player.gameStatus === 'ended') === past
    return (
      <>
        {shown ? (
          <SurfacePanel padding="none" className="overflow-hidden">
            <PlayedGame name={player.gameName} team={player.teamName} status={player.gameStatus} onOpen={() => navigate('/map')} />
          </SurfacePanel>
        ) : nothing}
        {player.kind === 'player' && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            <p className="max-w-prose text-sm text-muted-foreground">{t('saveProgressHint')}</p>
            <Button className="h-11" onClick={() => navigate('/account')}>{t('saveProgress')}</Button>
          </div>
        )}
      </>
    )
  }
  if (query.isPending) return <div role="status" aria-label={t('loadingGames')} className="space-y-2"><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
  if (query.isError) return <SurfacePanel><ErrorState title={t('connectionError')} retryLabel={t('retry')} onRetry={() => void query.refetch()} retrying={query.isFetching} /></SurfacePanel>

  const games = query.data.participations.filter((game) => (game.gameStatus === 'ended') === past)
  if (!games.length) return nothing
  return (
    <>
      {failed && <p role="alert" className="mb-3 text-sm text-destructive">{t('connectionError')}</p>}
      <SurfacePanel padding="none" className="divide-y divide-border overflow-hidden">
        {games.map((game) => (
          <PlayedGame
            key={game.gameId}
            name={game.gameName}
            team={game.teamName}
            status={game.gameStatus}
            busy={opening !== null}
            onOpen={() => {
              const id = encodeURIComponent(game.gameId)
              if (game.gameStatus === 'ended') navigate(`/profile?game=${id}&from=play#game-${id}`)
              else void open(game.gameId)
            }}
          />
        ))}
      </SurfacePanel>
    </>
  )
}

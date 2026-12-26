import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight } from 'lucide-react'
import type { Game } from '@/types'
import { useAccountSession, useServices } from '@/app/player/services'
import { useAuthStore } from '@/lib/auth/store'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { gamesApi } from '@/lib/api/games'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { Button } from '@/components/ui/button'
import { GameTrail } from '@/components/map/GameTrail'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/feedback/ErrorState'
import { gameWhen, setupTodo } from './gameFacts'
import { findRecentOrganizedGame, recentOrganizedGames } from './organizingRecency'
import { OrganizerSessionBridge } from './OrganizerSessionBridge'

/**
 * Home's organizer continuation, always below the active-player priority: the game last opened on
 * this device, else the first in the library. `games` is the library, when this session may read it.
 */
export function ContinueOrganizing({ games, fallback = null }: { games?: Game[]; fallback?: ReactNode }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const navigate = useNavigate()
  const operator = useAuthStore(s => s.isAuthenticated ? s.user : null)
  const account = useAccountSession()
  const services = useServices()
  const active = useWorkspaceContext(s => s.active)
  const orgId = active.type === 'org' ? active.orgId : null
  const accountId = operator?.id ?? (account.kind === 'operator' ? account.userId : null)
  const canOrganize = operator ? ['operator', 'admin'].includes(operator.role)
    : account.kind === 'operator' && ['operator', 'admin'].includes(account.role)
  const [opening, setOpening] = useState<{ accountId: string; gameId: string } | null>(null)
  const query = useQuery({
    queryKey: ['organizing-continuation', accountId, orgId, operator ? 'operator' : 'account'],
    enabled: !!accountId && canOrganize && opening?.accountId !== accountId,
    queryFn: async ({ signal }) => {
      const operatorVersion = useAuthStore.getState().sessionVersion
      const requireCurrent = () => {
        const current = useAuthStore.getState()
        const currentAccount = services.account.session.current
        const same = operator
          ? current.isAuthenticated && current.user?.id === accountId && current.sessionVersion === operatorVersion
          : currentAccount.kind === 'operator' && currentAccount.userId === accountId
        if (signal.aborted || !same) throw new Error('Account changed')
      }
      const ids = await recentOrganizedGames(accountId!, orgId)
      requireCurrent()
      return findRecentOrganizedGame(ids, orgId, async id => {
        requireCurrent()
        const game = await (operator ? gamesApi.getById(id) : services.account.api.games.get(id))
        requireCurrent()
        return game
      })
    },
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  })

  useEffect(() => {
    if (opening && operator?.id === opening.accountId && accountId === opening.accountId) {
      navigate(`/game/${opening.gameId}`)
    }
  }, [opening, operator?.id, accountId, navigate])

  if (!accountId || !canOrganize) return null
  if (opening?.accountId === accountId) return <OrganizerSessionBridge />
  if (query.isError) return (
    <section data-testid="continue-organizing-error">
      <ErrorState title={t('continueOrganizingError')} retryLabel={t('retry')} onRetry={() => void query.refetch()} />
    </section>
  )
  // Hide cached private names until the current account has revalidated access.
  if (query.isPending || query.isFetching) return <Skeleton role="status" aria-label={t('continueOrganizingLoading')} className="h-64" />
  const recent = query.data ?? games?.find((item) => item.status === 'setup') ?? games?.[0]
  if (!recent) return fallback
  const game = { ...recent, ...games?.find((item) => item.id === recent.id) }
  return <ContinueOrganizingCard game={game} onContinue={() => {
    if (operator) navigate(`/game/${game.id}`)
    else setOpening({ accountId, gameId: game.id })
  }} />
}

export function ContinueOrganizingCard({ game, onContinue }: {
  game: Pick<Game, 'name' | 'status'> & Partial<Pick<Game, 'startDate' | 'endDate' | 'summary'>>
  onContinue: () => void
}) {
  const { t, i18n } = useTranslation()
  const { summary } = game
  const todo = game.status === 'setup' && summary ? setupTodo(summary, t) : []
  const when = gameWhen({ startDate: null, endDate: null, ...game }, t, i18n.language)
  return (
    <section aria-label={t('experience.continueOrganizing')} data-testid="continue-organizing">
      <SurfacePanel padding="none" elevation="panel" className="overflow-hidden">
        {summary && <div className="bg-[var(--pf-color-surface-map)]"><GameTrail positions={summary.basePositions} status={game.status} className="mx-auto max-h-48" /></div>}
        <div className="p-5 md:p-7">
          <p className="text-sm font-medium text-muted-foreground">{t(`dashboard.lead.${game.status}`)}{when && ` · ${when}`}</p>
          <h2 className="mt-1 break-words font-display text-3xl font-bold leading-tight text-balance">{game.name}</h2>
          {!!todo.length && <p className="mt-2 text-muted-foreground">{t('dashboard.stillToDo', { list: new Intl.ListFormat(i18n.language).format(todo) })}</p>}
          <Button size="lg" className="mt-5 h-12 w-full text-base sm:w-auto" data-testid="continue-organizing-btn" onClick={onContinue}>
            {t('experience.continueOrganizing')}<ArrowRight size={18} aria-hidden />
          </Button>
        </div>
      </SurfacePanel>
    </section>
  )
}

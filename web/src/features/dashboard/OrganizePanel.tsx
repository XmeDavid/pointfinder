import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus, Upload } from 'lucide-react'
import { SearchInput } from '@/components/data/SearchInput'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { FrozenBlocker } from '@/components/feedback/FrozenBlocker'
import { ClubNav } from '@/components/layout/ClubNav'
import { PageHeader } from '@/components/layout/PageHeader'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { WelcomeCard } from '@/features/tutorials/WelcomeCard'
import { useWelcomeOffer } from '@/features/tutorials/useWelcomeOffer'
import { useLibraryGames } from '@/hooks/queries/useGames'
import { useQuota } from '@/hooks/queries/useQuota'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import type { Game } from '@/types'
import { CreateGameDialog } from './CreateGameDialog'
import { EndedGameRow, LiveGameCard, SetupGameCard } from './GameCard'
import { groupGames } from './gameFacts'
import { ImportGameDialog } from './ImportGameDialog'
import { whatNeedsMe } from './libraryPrompt'
import { PendingGameInvites } from './PendingGameInvites'
import { PendingOrgInvites } from './PendingOrgInvites'

const SEARCH_FROM = 6
const ENDED_SHOWN = 5

/** The organizer's library: running games on top, games in the making below, finished ones out of the way. */
export function OrganizePanel() {
  const { t } = useTranslation()
  const active = useWorkspaceContext((s) => s.active)
  const { data: games, isLoading, isError, isPaused, isFetching, refetch } = useLibraryGames()
  const { data: quota } = useQuota()
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const welcome = useWelcomeOffer(games)
  const empty = games?.length === 0

  // The personal active-game limit is a personal-workspace rule: an org game
  // is bounded by the org plan's live-game limit at go-live instead, so
  // creating one here is never blocked by the organizer's own quota.
  const atGameLimit =
    active.type === 'personal' &&
    quota != null &&
    quota.limits.maxActiveGames !== null &&
    quota.usage.currentActiveGames >= quota.limits.maxActiveGames

  const query = search.trim().toLowerCase()
  const found = games?.filter((game) => game.name.toLowerCase().includes(query)) ?? []

  const actions = (
    <>
      <Button variant="outline" className="h-11" data-testid="import-game-btn" onClick={() => setImporting(true)}>
        <Upload size={16} aria-hidden />
        {t('dashboard.importBtn')}
      </Button>
      <Button variant={welcome ? 'outline' : 'default'} className="h-11" data-testid="create-game-btn" disabled={atGameLimit} aria-describedby={atGameLimit ? 'game-limit' : undefined} onClick={() => setCreating(true)}>
        <Plus size={17} aria-hidden />
        {t('games.newGame')}
      </Button>
    </>
  )
  return (
    <>
      <ClubNav />
      <FrozenBlocker>
        <PageHeader
          title={t(active.type === 'org' ? 'dashboard.clubGames' : 'dashboard.yourGames')}
          intro={games && !empty ? whatNeedsMe(games, t) : undefined}
          actions={empty ? undefined : actions}
        />
        <PendingOrgInvites />
        <PendingGameInvites />
        {atGameLimit && (
          <p id="game-limit" className="mb-6 rounded-lg border border-border bg-muted px-4 py-3 text-sm">
            {t('quota.gameLimit')} <Link to="/billing" className="font-semibold text-primary underline underline-offset-4">{t('dashboard.seePlan')}</Link>
          </p>
        )}

        {isLoading && (
          <div role="status" aria-label={t('common.loading')} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-52 sm:col-span-2 lg:col-span-3" />
            {[1, 2, 3].map((n) => <Skeleton key={n} className="h-64" />)}
          </div>
        )}
        {(isError || isPaused) && !games && (
          <SurfacePanel>
            <ErrorState title={t('dashboard.loadFailed')} description={t('dashboard.loadFailedHint')} retryLabel={t('experience.retry')} onRetry={() => void refetch()} retrying={isFetching} />
          </SurfacePanel>
        )}

        {welcome && (
          <>
            <WelcomeCard games={games} />
            <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <p className="text-sm text-muted-foreground">{t('dashboard.onYourOwn')}</p>
              <div className="flex flex-wrap justify-center gap-2">{actions}</div>
            </div>
          </>
        )}
        {empty && !welcome && (
          <EmptyState
            data-testid="dashboard-empty-state"
            scene="empty-games"
            title={active.type === 'org' ? t('dashboard.clubNoGames', { club: active.orgName }) : t('dashboard.noGamesYet')}
            description={t('dashboard.createYourFirst')}
            action={<div className="mt-2 flex flex-wrap justify-center gap-2">{actions}</div>}
          />
        )}

        {games && games.length >= SEARCH_FROM && (
          <SearchInput value={search} onChange={setSearch} placeholder={t('dashboard.searchPlaceholder')} className="mb-8 max-w-sm [&_input]:min-h-11 [&_input]:bg-card" />
        )}
        {!!games?.length && !found.length && (
          <EmptyState scene="no-results" title={t('dashboard.noMatches', { query: search.trim() })} action={<Button variant="outline" className="mt-2 h-11" onClick={() => setSearch('')}>{t('dashboard.showAllGames')}</Button>} />
        )}
        {!!found.length && <Library games={found} searching={!!query} />}

        {active.type === 'personal' && !welcome && !!games && (
          <p className="mt-10 border-t border-border pt-5 text-sm text-muted-foreground">
            {t('dashboard.clubPrompt')}{' '}
            <Link to="/org/create" className="font-semibold text-foreground underline underline-offset-4 hover:text-primary">{t('workspace.createOrg')}</Link>
          </p>
        )}
      </FrozenBlocker>

      <CreateGameDialog open={creating} onClose={() => setCreating(false)} />
      <ImportGameDialog open={importing} onClose={() => setImporting(false)} />
    </>
  )
}

function Library({ games, searching }: { games: Game[]; searching: boolean }) {
  const { t } = useTranslation()
  const [allEnded, setAllEnded] = useState(false)
  const { live, setup, ended } = groupGames(games)
  const shownEnded = allEnded || searching ? ended : ended.slice(0, ENDED_SHOWN)
  return (
    <div className="flex flex-col gap-10">
      {!!live.length && (
        <Group title={t('dashboard.groups.live')}>
          <div className="flex flex-col gap-4">{live.map((game) => <LiveGameCard key={game.id} game={game} />)}</div>
        </Group>
      )}
      {!!setup.length && (
        <Group title={t('dashboard.groups.setup')}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{setup.map((game) => <SetupGameCard key={game.id} game={game} />)}</div>
        </Group>
      )}
      {!!ended.length && (
        <Group title={t('dashboard.groups.ended')}>
          <SurfacePanel padding="none" className="divide-y divide-border overflow-hidden">
            {shownEnded.map((game) => <EndedGameRow key={game.id} game={game} />)}
            {shownEnded.length < ended.length && (
              <button type="button" onClick={() => setAllEnded(true)} className="min-h-12 w-full cursor-pointer px-4 text-left text-sm font-semibold text-primary hover:bg-muted">
                {t('dashboard.showEnded', { count: ended.length })}
              </button>
            )}
          </SurfacePanel>
        </Group>
      )}
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 font-display text-xl font-bold">{title}</h2>
      {children}
    </section>
  )
}

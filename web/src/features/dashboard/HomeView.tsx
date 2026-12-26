import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight } from 'lucide-react'
import { EmptyState } from '@/components/feedback/EmptyState'
import { Scene } from '@/components/illustration/Scene'
import { PageHeader } from '@/components/layout/PageHeader'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { Button } from '@/components/ui/button'
import { WelcomeCard } from '@/features/tutorials/WelcomeCard'
import { useWelcomeOffer } from '@/features/tutorials/useWelcomeOffer'
import { CurrentGameCard } from '@/features/user-home/CurrentGameCard'
import { DiscoverySection } from '@/features/user-home/DiscoverySection'
import { TeamCodeField } from '@/features/user-home/TeamCodeField'
import { useCurrentGame } from '@/features/user-home/useCurrentGame'
import { useLibraryGames } from '@/hooks/queries/useGames'
import { usePerson } from '@/hooks/usePerson'
import { ContinueOrganizing } from './ContinueOrganizing'
import { CreateGameDialog } from './CreateGameDialog'
import { LiveGameCard } from './GameCard'
import { groupGames } from './gameFacts'
import { whatNeedsMe } from './libraryPrompt'
import { PendingGameInvites } from './PendingGameInvites'
import { PendingOrgInvites } from './PendingOrgInvites'

const LIVE_SHOWN = 2

/** Home answers "what needs me, and where was I?": the game being played, then the games being run, then what else there is. */
export function HomeView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const { name, organizer, canOrganize } = usePerson()
  const current = useCurrentGame()
  const playing = !!current && current.status !== 'ended'
  const title = name ? t('welcome', { name: name.split(' ')[0] }) : t('welcomeNobody')
  const lead = playing ? <CurrentGameCard game={current} /> : organizer ? <OrganizerLead /> : canOrganize ? <ContinueOrganizing fallback={<OpenLibrary />} /> : null

  return (
    <>
      {organizer && !playing ? <OrganizerHeader title={title} /> : <PageHeader title={title} intro={t(playing ? 'introPlaying' : canOrganize ? 'introOrganizer' : 'introPlayer')} />}
      {organizer && (
        <>
          <PendingOrgInvites />
          <PendingGameInvites />
        </>
      )}
      {lead ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="min-w-0">{lead}</div>
          <SurfacePanel padding="md">
            <TeamCodeField />
          </SurfacePanel>
        </div>
      ) : (
        <SurfacePanel padding="none" elevation="panel" className="flex flex-col items-center gap-x-8 gap-y-3 p-6 sm:flex-row sm:p-8">
          <Scene name="join" size={220} eager className="w-40 shrink-0 sm:w-52" />
          <div className="w-full min-w-0 max-w-md">
            <h2 className="font-display text-2xl font-bold leading-tight">{t('joinTitle')}</h2>
            <p className="mb-4 mt-1.5 text-muted-foreground">{t('joinHint')}</p>
            <TeamCodeField prominent />
          </div>
        </SurfacePanel>
      )}
      <DiscoverySection />
    </>
  )
}

/** The library says in one sentence what waits; Home says the same one. */
function OrganizerHeader({ title }: { title: string }) {
  const { t } = useTranslation()
  const { data: games } = useLibraryGames()
  return <PageHeader title={title} intro={games?.length ? whatNeedsMe(games, t) : t('experience.introOrganizer')} />
}

function OrganizerLead() {
  const { t } = useTranslation()
  const { data: games } = useLibraryGames()
  const welcome = useWelcomeOffer(games)
  const [creating, setCreating] = useState(false)
  if (welcome) return <WelcomeCard games={games} />
  if (games?.length === 0) {
    return (
      <SurfacePanel padding="md" elevation="panel">
        <EmptyState
          scene="empty-games"
          title={t('dashboard.firstGameTitle')}
          description={t('dashboard.createYourFirst')}
          action={
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <Button size="lg" onClick={() => setCreating(true)}>{t('games.newGame')}</Button>
              <Link to="/tutorials" className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground">{t('dashboard.guided')}</Link>
            </div>
          }
        />
        <CreateGameDialog open={creating} onClose={() => setCreating(false)} />
      </SurfacePanel>
    )
  }
  const { live } = groupGames(games ?? [])
  if (!live.length) return <ContinueOrganizing games={games} fallback={<OpenLibrary />} />
  return (
    <section aria-label={t('dashboard.groups.live')} className="flex flex-col gap-4">
      {live.slice(0, LIVE_SHOWN).map((game) => <LiveGameCard key={game.id} game={game} />)}
      <Link to="/dashboard?view=organize" className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-semibold text-primary">
        {t('dashboard.allYourGames')}
        <ArrowRight size={16} aria-hidden />
      </Link>
    </section>
  )
}

function OpenLibrary() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <SurfacePanel padding="lg" elevation="panel">
      <h2 className="font-display text-2xl font-bold">{t('dashboard.yourGames')}</h2>
      <p className="mt-1.5 text-muted-foreground">{t('dashboard.libraryHint')}</p>
      <Button size="lg" className="mt-5" onClick={() => navigate('/dashboard?view=organize')}>{t('dashboard.openLibrary')}</Button>
    </SurfacePanel>
  )
}

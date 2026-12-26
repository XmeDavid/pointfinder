import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Circle, CircleCheck, MapPin, Radio, UsersRound } from 'lucide-react'
import type { Game, GameListSummary } from '@/types'
import { GameTrail } from '@/components/map/GameTrail'
import { StatusBadge } from '@/components/status'
import { isPracticeGame } from '@/features/tutorials/practiceGame'
import { cn } from '@/lib/utils/cn'
import { gameWhen, setupTodo } from './gameFacts'

function PracticeBadge({ game }: { game: Game }) {
  const { t } = useTranslation()
  if (!isPracticeGame(game)) return null
  return <StatusBadge tone="info" label={t('tutorials.practice.badge')} data-testid={`practice-badge-${game.id}`} />
}

/** The name is the link and covers the whole card, so the card is one target with one name. */
function GameName({ game, className }: { game: Game; className?: string }) {
  return (
    <h3 className={cn('line-clamp-3 break-words font-display font-bold leading-tight text-foreground', className)}>
      <Link to={`/game/${game.id}`} className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring">
        {game.name}
      </Link>
    </h3>
  )
}

function Counts({ summary }: { summary: GameListSummary }) {
  const { t } = useTranslation()
  return (
    <>
      {!!summary.baseCount && <span className="inline-flex items-center gap-1.5"><MapPin size={15} aria-hidden />{t('dashboard.baseCount', { count: summary.baseCount })}</span>}
      {!!summary.teamCount && <span className="inline-flex items-center gap-1.5"><UsersRound size={15} aria-hidden />{t('dashboard.teamCount', { count: summary.teamCount })}</span>}
    </>
  )
}

const facts = 'flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground'
const card = 'group relative overflow-hidden rounded-lg border bg-card transition-colors'

/** A game that is running now: the widest thing in the library, with what waits for the organizer said in words. */
export function LiveGameCard({ game }: { game: Game }) {
  const { t, i18n } = useTranslation()
  const waiting = game.summary?.pendingReviewCount
  const when = gameWhen(game, t, i18n.language)
  return (
    <article data-testid={`game-card-${game.id}`} data-status="live" className={cn(card, 'border-success shadow-panel hover:border-primary md:flex')}>
      {game.summary && (
        <div className="flex items-center bg-[var(--pf-color-surface-map)] md:w-80 md:shrink-0 lg:w-96">
          <GameTrail positions={game.summary.basePositions} status="live" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-5 md:justify-center md:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success px-2.5 py-0.5 text-xs font-semibold leading-5 text-success-foreground"><Radio size={13} aria-hidden />{t('dashboard.liveNow')}</span>
          <PracticeBadge game={game} />
          {when && <span className="text-sm text-muted-foreground">{when}</span>}
        </div>
        <GameName game={game} className="text-2xl md:text-3xl" />
        {game.summary && <p className={facts}><Counts summary={game.summary} /></p>}
        <p className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-sm font-semibold">
          {waiting ? (
            <span className="inline-flex items-center gap-2 text-foreground" data-testid={`waiting-${game.id}`}>
              <span className="min-w-6 rounded-full bg-warning px-1.5 text-center leading-6 tabular-nums text-warning-foreground" aria-hidden>{waiting}</span>
              <span><span className="sr-only">{waiting} </span>{t('dashboard.answersWaiting', { count: waiting })}</span>
            </span>
          ) : (
            <span className="font-normal text-muted-foreground">{waiting === 0 ? t('dashboard.nothingWaiting') : ''}</span>
          )}
          <span className="inline-flex items-center gap-1.5 text-primary" aria-hidden>{t('dashboard.openGame')}<ArrowRight size={16} /></span>
        </p>
      </div>
    </article>
  )
}

/** A game still being made: its drawing and what is left to do. */
export function SetupGameCard({ game }: { game: Game }) {
  const { t, i18n } = useTranslation()
  const when = gameWhen(game, t, i18n.language)
  const todo = game.summary && setupTodo(game.summary, t)
  return (
    <article data-testid={`game-card-${game.id}`} data-status={game.status} className={cn(card, 'flex flex-col border-border hover:border-primary')}>
      {game.summary && <GameTrail positions={game.summary.basePositions} status="setup" className="border-b border-border" />}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <GameName game={game} className="text-lg" />
        <p className={cn(facts, 'pb-1')}>
          <PracticeBadge game={game} />
          {when && <span>{when}</span>}
          {game.summary ? <Counts summary={game.summary} /> : game.description && <span className="line-clamp-2">{game.description}</span>}
        </p>
        {todo && (
          <ul className="mt-auto flex flex-col gap-1.5 border-t border-border pt-3 text-sm" data-testid={`todo-${game.id}`}>
            {todo.length
              ? todo.map((item) => <Todo key={item} icon={<Circle size={14} className="text-muted-foreground" aria-hidden />}>{item}</Todo>)
              : <Todo icon={<CircleCheck size={15} className="text-success" aria-hidden />}>{t('dashboard.todo.none')}</Todo>}
          </ul>
        )}
      </div>
    </article>
  )
}

function Todo({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <li className="flex items-center gap-2">{icon}{children}</li>
}

/** A finished game: one quiet line, still one tap from its results. */
export function EndedGameRow({ game }: { game: Game }) {
  const { t, i18n } = useTranslation()
  const when = gameWhen(game, t, i18n.language)
  return (
    <article data-testid={`game-card-${game.id}`} data-status="ended" className="relative flex min-h-16 flex-col justify-center gap-x-6 gap-y-1 px-4 py-3 hover:bg-muted sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-2">
        <GameName game={game} className="text-base" />
        <PracticeBadge game={game} />
      </div>
      <p className={cn(facts, 'shrink-0')}>
        {game.summary && <Counts summary={game.summary} />}
        {when && <span className="sm:min-w-24 sm:text-right">{when}</span>}
      </p>
    </article>
  )
}

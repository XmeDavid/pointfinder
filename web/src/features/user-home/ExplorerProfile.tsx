import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { PageSection } from '@/components/layout/PageSection'
import { useAccountProfile } from '@/features/profile/useAccountProfile'

/** What the person has done out there: their level, and every game they finished. */
export function ExplorerProfile() {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'experience' })
  const query = useAccountProfile()
  const { hash } = useLocation()
  const profile = query.data

  useEffect(() => {
    if (hash.startsWith('#game-')) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [hash, profile?.placements.length])

  if (query.isError) {
    return (
      <PageSection title={t('yourJourneys')}>
        <ErrorState title={t('connectionError')} retryLabel={t('retry')} onRetry={() => void query.refetch()} />
      </PageSection>
    )
  }
  if (!profile) return <PageSection title={t('yourJourneys')}><LoadingState className="py-8" /></PageSection>

  const number = (value: number) => value.toLocaleString(i18n.language)
  const facts = [
    { value: t('level', { level: profile.level }), label: t('nextLevel', { count: profile.xpForNextLevel - profile.xp, level: profile.level + 1 }) },
    { value: `${number(profile.xp)} XP`, label: t('earnedSoFar') },
    { value: number(profile.gamesCompleted), label: t('gamesCompleted') },
    { value: number(profile.basesCompleted), label: t('basesCompleted') },
  ]
  return (
    <PageSection title={t('yourJourneys')} hint={t('xpDuringPlay')}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 py-5 sm:grid-cols-4">
        {facts.map(({ value, label }) => (
          <div key={label} className="flex flex-col-reverse justify-end">
            <dt className="mt-0.5 text-sm text-muted-foreground">{label}</dt>
            <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {profile.placements.map((game, index) => (
        <div
          key={`${game.gameId}-${game.endedAt}-${index}`}
          id={game.gameId ? `game-${game.gameId}` : undefined}
          className="-mx-4 flex items-center justify-between gap-4 px-4 py-3 target:bg-muted"
        >
          <div className="min-w-0">
            <p className="break-words font-display text-base font-bold">{game.gameName}</p>
            {game.teamName && <p className="text-sm text-muted-foreground">{t('team', { name: game.teamName })}</p>}
          </div>
          <div className="shrink-0 text-right text-sm">
            {game.placement !== null && <p className="font-medium">{t(game.tied ? 'placementTied' : 'placement', { place: game.placement, total: game.teams })}</p>}
            <p className="text-muted-foreground">+{number(game.xp)} XP</p>
          </div>
        </div>
      ))}
    </PageSection>
  )
}

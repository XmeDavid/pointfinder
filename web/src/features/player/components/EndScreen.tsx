import { useTranslation } from 'react-i18next'
import { Button, Scene } from '@/components'
import type { Logbook } from '@/features/player/logbook'
import { GameResultCard } from './GameResultCard'
import { TeamTrail } from './TeamTrail'

/** The game is over: what the team did together, its result as far as players may see it, and the trail it walked. */
export function EndScreen({ gameId, stateVersion, teamName, logbook, onShowMap }: { gameId: string; stateVersion: number; teamName: string; logbook: Logbook | null; onShowMap: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 pb-[calc(var(--safe-bottom)+1.5rem)]">
      <div className="flex flex-col items-center text-center">
        <Scene name="finished" size={200} eager />
        <h2 className="mt-2 text-balance text-3xl font-bold">{t('end.title', { team: teamName })}</h2>
        {logbook && <p className="mt-2 text-lg text-muted-foreground">{t('end.done', { done: logbook.summary.completed, count: logbook.summary.total })}</p>}
      </div>
      <GameResultCard gameId={gameId} stateVersion={stateVersion} />
      {logbook && logbook.entries.length > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="font-display text-xl font-bold">{t('end.trail')}</h3>
          <TeamTrail logbook={logbook} />
        </section>
      )}
      <Button variant="outline" size="lg" className="bg-card" onClick={onShowMap}>{t('end.map')}</Button>
    </main>
  )
}

/**
 * First-run offer for the guided `first-game` tutorial.
 *
 * Shown only on an empty personal dashboard with no progress row for the
 * scenario. Skip writes a `skipped` row so the card never comes back; the
 * scenario stays reachable from the tutorials library.
 */
import { useTranslation } from 'react-i18next'
import { Clock3 } from 'lucide-react'
import { Scene } from '@/components/illustration/Scene'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { Button } from '@/components/ui/button'
import type { Game } from '@/types'
import { useTourStore } from './store'
import { useWelcomeOffer } from './useWelcomeOffer'

export function WelcomeCard({ games }: { games: Game[] | undefined }) {
  const { t } = useTranslation()
  const offered = useWelcomeOffer(games)
  const start = useTourStore((s) => s.start)
  const skip = useTourStore((s) => s.skip)
  if (!offered) return null

  return (
    <SurfacePanel padding="none" data-testid="tutorial-welcome-card" className="flex flex-col items-center gap-x-8 gap-y-2 p-6 sm:flex-row sm:p-8">
      <Scene name="empty-games" size={240} eager className="w-44 shrink-0 sm:w-60" />
      <div className="min-w-0">
        <h2 className="font-display text-2xl font-bold leading-tight text-balance">{t('tutorials.welcome.title')}</h2>
        <p className="mt-2 max-w-prose text-muted-foreground">{t('tutorials.welcome.body')}</p>
        <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground"><Clock3 size={15} aria-hidden />{t('tutorials.welcome.duration')}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="button" size="lg" data-testid="tutorial-welcome-start" onClick={() => start('first-game', { gamesAtStart: (games ?? []).map((g) => g.id) })}>
            {t('tutorials.welcome.start')}
          </Button>
          <Button type="button" size="lg" variant="ghost" className="px-4" data-testid="tutorial-welcome-skip" onClick={() => skip('first-game')}>
            {t('tutorials.welcome.skip')}
          </Button>
        </div>
      </div>
    </SurfacePanel>
  )
}

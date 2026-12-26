import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, FileText } from 'lucide-react'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { BasePin } from '@/components/map/BasePin'
import { basePinStateOf } from '@/components/map/basePinState'
import { Button } from '@/components/ui/button'
import type { useCurrentGame } from './useCurrentGame'

/** More pins than this no longer read as a trail in one glance. */
const PINS_SHOWN = 12

/** The game this person is playing, with the bases their team already has. */
export function CurrentGameCard({ game }: { game: NonNullable<ReturnType<typeof useCurrentGame>> }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const navigate = useNavigate()
  const { progress } = game
  const done = progress?.filter((base) => base.status === 'completed').length ?? 0
  return (
    <SurfacePanel padding="none" elevation="panel" role="region" aria-label={t('ongoingGame')} className="border-primary p-5 md:p-7">
      <p className="text-sm font-semibold text-primary">{t(game.status === 'live' ? 'playingNow' : 'ongoingGame')}</p>
      <h2 className="mt-1 break-words font-display text-3xl font-bold leading-tight text-balance">{game.name}</h2>
      <p className="mt-1.5 text-muted-foreground">{t('team', { name: game.team })}</p>
      {!!progress?.length && (
        <div className="mt-5">
          {progress.length <= PINS_SHOWN && (
            <div className="relative flex justify-between gap-1 before:absolute before:inset-x-3 before:bottom-0 before:border-t-2 before:border-dashed before:border-border" aria-hidden>
              {progress.map((base) => <BasePin key={base.baseId} size="sm" state={basePinStateOf(base.status)} className="z-10" />)}
            </div>
          )}
          <p className="mt-3 text-sm font-medium">{t('basesDone', { done, count: progress.length })}</p>
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button size="lg" className="h-12 w-full text-base sm:w-auto" onClick={() => navigate('/')}>
          {t('continue')}
          <ArrowRight size={18} aria-hidden />
        </Button>
        <Link to="/documents" className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-muted-foreground hover:text-foreground">
          <FileText size={17} aria-hidden />
          {t('gameDocuments')}
        </Link>
      </div>
    </SurfacePanel>
  )
}

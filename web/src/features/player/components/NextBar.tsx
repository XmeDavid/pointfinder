import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { buttonVariants } from '@/components'
import { useLocationStore } from '@/app/player/locationStore'
import { nextStop } from '@/features/player/logbook'
import type { PlayerGame } from '@/features/player/usePlayerGame'
import { ActionBar } from './Screen'

/** The way on after a base is dealt with: the map, already pointing at the next one. */
export function NextBar({ game, baseId }: { game: PlayerGame; baseId: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const fix = useLocationStore((s) => s.fix)
  const live = (game.snapshot?.game.status ?? 'live') === 'live'
  const next = live ? nextStop({ logbook: game.logbook, data: game.data, teamId: game.teamId, route: game.route, fix }) : null
  const target = next && next.entry.baseId !== baseId ? next.entry : null
  return (
    <ActionBar>
      <Link to="/map" state={target ? { baseId: target.baseId } : undefined} className={buttonVariants()} onClick={() => game.clearUnlocked()}>
        <span className="truncate">{target ? t('next.to', { title: target.title || t('next.unnamed') }) : t('result.backToMap')}</span>
        {target && <ArrowRight className="h-5 w-5" aria-hidden />}
      </Link>
    </ActionBar>
  )
}

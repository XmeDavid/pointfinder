import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Bell, ChevronRight } from 'lucide-react'
import { buttonVariants, cn } from '@/components'
import { useUnseenCount } from '@/features/player/useUnseenCount'
import type { ProgressSummary } from '@pointfinder/game-core'
import { PlayerMenu } from './PlayerMenu'

/** One row over the map: which game, how far the team is (it opens the trail), messages, and everything else. */
export function PlayerHeader({ gameName, teamName, summary, tour }: { gameName: string; teamName: string; summary?: ProgressSummary; tour?: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const unseen = useUnseenCount()
  return (
    <header className="pointer-events-auto flex items-center gap-2 rounded-lg border border-border bg-card p-1.5 shadow-overlay" data-tour="player-header">
      <Link to="/list" className="flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-md px-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="player-logbook-btn">
        <span className="min-w-0">
          <h1 className="truncate text-lg font-bold leading-tight">{gameName}</h1>
          <span className="flex text-sm leading-tight text-muted-foreground">
            <span className="truncate">{teamName}</span>
            {summary && <span className="shrink-0 tabular-nums">&nbsp;· {t('logbook.doneOf', { done: summary.completed, total: summary.total })}</span>}
          </span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
      </Link>
      <div className="flex shrink-0 items-center gap-1.5" data-tour="player-tools">
        <Link to="/inbox" className={cn(buttonVariants({ variant: 'outline' }), 'relative h-11 w-11 bg-card p-0')} aria-label={unseen > 0 ? `${t('map.inbox')} (${unseen})` : t('map.inbox')} data-testid="player-inbox-btn">
          <Bell className="h-5 w-5" aria-hidden />
          {unseen > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full border-2 border-card bg-destructive px-1 text-center text-[11px] font-bold leading-4 text-destructive-foreground" aria-hidden>{unseen > 9 ? '9+' : unseen}</span>}
        </Link>
        <PlayerMenu tour={tour} />
      </div>
    </header>
  )
}

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { motion, useReducedMotion } from 'motion/react'
import { X } from 'lucide-react'
import { useGameStream } from '@/hooks/subscriptions/useGameStream'
import { useTeams } from '@/hooks/queries/useTeams'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { cn } from '@/lib/utils'
import { useWorkspaceStore } from '@/stores/workspace'
import { ActivityFeed } from './ActivityFeed'
import { StatsBar } from './StatsBar'
import { Leaderboard } from './Leaderboard'
import { TeamInspector } from './TeamInspector'
import { BaseInspector } from './BaseInspector'
import { NotificationSender } from './NotificationSender'
import { NeedsYou, NeedsYouStrip } from './NeedsYou'
import { sidePanelClass } from './sidePanel'

export function CommandOverlay({ gameId }: { gameId: string }) {
  const { t } = useTranslation()
  const connectionError = useGameStream(gameId)
  const inspectedTeamId = useWorkspaceStore((s) => s.inspectedTeamId)
  const inspectedBaseId = useWorkspaceStore((s) => s.inspectedBaseId)
  const notificationSenderOpen = useWorkspaceStore((s) => s.notificationSenderOpen)
  const impersonatedTeamId = useWorkspaceStore((s) => s.impersonatedTeamId)
  const impersonateTeam = useWorkspaceStore((s) => s.impersonateTeam)
  const { data: teams = [] } = useTeams(gameId)
  const viewedTeam = teams.find((team) => team.id === impersonatedTeamId)
  const isMobile = useIsMobile()
  const reduceMotion = useReducedMotion()
  const [activityOpen, setActivityOpen] = useState(false)
  const inspecting = !!inspectedTeamId || !!inspectedBaseId
  const showActivity = isMobile ? activityOpen && !inspecting : !inspecting

  // The column covers the map's right edge, so the map's own controls move beside it.
  useEffect(() => {
    if (isMobile) return
    const root = document.documentElement
    root.classList.add('map-column')
    return () => root.classList.remove('map-column')
  }, [isMobile])

  return (
    <>
      <div className="pointer-events-none absolute inset-x-2 top-[var(--workspace-top)] z-20 flex flex-col items-center gap-2 md:left-60 md:right-[320px] xl:right-[360px] [&>*]:pointer-events-auto">
        {connectionError && (
          <OverlayPanel
            data-testid="ws-error-banner"
            role="status"
            padding="none"
            className="border-destructive px-3 py-2 text-sm text-destructive"
          >
            {t('workspace.connectionIssue', { error: connectionError })}
          </OverlayPanel>
        )}
        {isMobile && !activityOpen && !inspecting && <NeedsYouStrip gameId={gameId} onOpen={() => setActivityOpen(true)} />}
        {viewedTeam && (
          <OverlayPanel padding="none" shape="pill" data-testid="viewing-team" className="flex max-w-full items-center gap-2 pl-3 text-sm">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: viewedTeam.color }} />
            <span className="min-w-0 truncate">{t('mapPage.viewingTeam', { team: viewedTeam.name })}</span>
            <button type="button" onClick={() => impersonateTeam(null)} aria-label={t('command.leaderboard.viewAll')} className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:h-9 md:w-9">
              <X size={16} aria-hidden />
            </button>
          </OverlayPanel>
        )}
      </div>

      {showActivity && (
        <OverlayPanel padding="none" shape={isMobile ? 'sheet' : 'default'} className={cn(sidePanelClass(isMobile), 'z-20')}>
          <NeedsYou gameId={gameId} />
          <ActivityFeed gameId={gameId} onCollapse={isMobile ? () => setActivityOpen(false) : undefined} />
        </OverlayPanel>
      )}

      {(!isMobile || !activityOpen) && (
        <>
          <StatsBar gameId={gameId} onOpenActivity={isMobile ? () => setActivityOpen(true) : undefined} />
          <Leaderboard gameId={gameId} />
        </>
      )}

      {inspecting && (
        <motion.div
          key={inspectedTeamId ?? inspectedBaseId}
          initial={{ opacity: 0, ...(reduceMotion ? {} : isMobile ? { y: 24 } : { x: 24 }) }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          transition={{ duration: 0.2 }}
          className={cn(sidePanelClass(isMobile), 'z-30')}
        >
          {inspectedTeamId
            ? <TeamInspector gameId={gameId} disconnected={!!connectionError} />
            : <BaseInspector gameId={gameId} disconnected={!!connectionError} />}
        </motion.div>
      )}
      {notificationSenderOpen && <NotificationSender gameId={gameId} />}
    </>
  )
}

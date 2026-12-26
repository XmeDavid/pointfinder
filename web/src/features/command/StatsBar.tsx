import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Activity, MapPin, MessageSquare, Trophy, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { useDashboardStats } from '@/hooks/queries/useMonitoring'
import { useElapsedTimer } from '@/hooks/ui/useElapsedTimer'
import { cn } from '@/lib/utils/cn'
import { useWorkspaceStore } from '@/stores/workspace'

/** The game in four numbers, and what the organizer can do about them. */
export function StatsBar({
  gameId,
  onOpenActivity,
}: {
  gameId: string
  onOpenActivity?: () => void
}) {
  const { t } = useTranslation()
  const { data: stats } = useDashboardStats(gameId)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const toggleNotificationSender = useWorkspaceStore((s) => s.toggleNotificationSender)
  const notificationSenderOpen = useWorkspaceStore((s) => s.notificationSenderOpen)
  const toggleTeamLocations = useWorkspaceStore((s) => s.toggleTeamLocations)
  const teamLocationsVisible = useWorkspaceStore((s) => s.teamLocationsVisible)
  const elapsed = useElapsedTimer(stats?.startDate ?? null)
  const bar = useRef<HTMLDivElement>(null)

  // On a phone the bar sits above the navigation; the map's own controls and the leaderboard sit above the bar.
  useLayoutEffect(() => {
    if (!bar.current || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    const observer = new ResizeObserver(() => root.style.setProperty('--map-inset-bottom', `${(bar.current?.offsetHeight ?? 0) + 16}px`))
    observer.observe(bar.current)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--map-inset-bottom')
    }
  }, [])

  const pending = stats?.pendingSubmissions ?? 0
  const total = stats?.totalSubmissions ?? 0
  const progress = total > 0 ? Math.round(((stats?.completedSubmissions ?? 0) / total) * 100) : 0

  return (
    <OverlayPanel
      ref={bar}
      padding="none"
      role="group"
      aria-label={t('command.stats.label')}
      data-testid="stats-bar"
      className="absolute bottom-16 left-2 right-2 z-20 flex flex-col divide-y divide-border md:bottom-3 md:left-3 md:right-auto xl:flex-row xl:divide-x xl:divide-y-0"
    >
      <div className="grid grid-cols-4 items-stretch px-1 py-1.5 md:flex md:gap-1 md:px-2">
        <Stat testId="stat-teams" label={t('command.stats.teams')}>{stats?.totalTeams ?? 0}</Stat>
        <Stat testId="stat-pending" label={t('command.stats.pending')} className={pending > 0 ? 'text-warning' : undefined}>{pending}</Stat>
        <Stat testId="stat-progress" label={t('command.stats.progress')}>{progress}%</Stat>
        <Stat testId="stat-elapsed" label={t('command.stats.elapsed')} className="max-md:text-base max-md:leading-7">{elapsed}</Stat>
      </div>
      <div className="flex items-stretch gap-1 p-1.5">
        <Action testId="team-locations-btn" icon={MapPin} label={t('command.stats.players')} pressed={teamLocationsVisible} onClick={toggleTeamLocations} />
        <Action testId="rescue-btn" icon={MessageSquare} label={t('command.stats.notify')} pressed={notificationSenderOpen} onClick={toggleNotificationSender} />
        {/* Results live inside Monitor (OW-32): standings, breakdown and exports. */}
        <Action testId="mode-results" icon={Trophy} label={t('command.stats.results')} title={t('workspace.resultsHint')} onClick={() => setMode('results')} />
        {onOpenActivity && <Action testId="mobile-activity-btn" icon={Activity} label={t('command.stats.activity')} onClick={onOpenActivity} />}
      </div>
    </OverlayPanel>
  )
}

function Stat({ testId, label, className, children }: { testId: string; label: string; className?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col-reverse px-2 md:px-3">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div data-testid={testId} className={cn('font-display text-xl font-bold leading-7 tabular-nums', className)}>{children}</div>
    </div>
  )
}

function Action({ testId, icon: Icon, label, title, pressed, onClick }: {
  testId: string
  icon: LucideIcon
  label: string
  title?: string
  pressed?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      title={title}
      aria-pressed={pressed}
      className={cn(
        'flex min-h-12 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md border px-1 text-xs font-medium md:flex-auto outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-10 md:flex-row md:gap-2 md:px-3 md:text-sm',
        pressed ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-accent hover:text-accent-foreground',
      )}
    >
      <Icon size={18} className="shrink-0" aria-hidden />
      <span className="max-w-full truncate">{label}</span>
    </button>
  )
}

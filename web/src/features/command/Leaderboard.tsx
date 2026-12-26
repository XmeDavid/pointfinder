import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Trophy } from 'lucide-react'
import { EmptyState } from '@/components/feedback/EmptyState'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import {
  CheckInMethodIcon,
  locationSignalDotClass,
  locationSignalLabelKey,
  type LocationSignalStatus,
} from '@/components/status'
import { cn } from '@/lib/utils'
import { useLeaderboard, useProgress } from '@/hooks/queries/useMonitoring'
import type { CheckInMethod } from '@/types/checkIn'
import { useTeamLocations } from '@/hooks/queries/useTeamLocations'
import { useNow } from '@/hooks/ui/useNow'
import { useWorkspaceStore } from '@/stores/workspace'
import { lastSeenByTeam, QUIET_MS } from './attention'

function signalOf(ageMs: number | null): LocationSignalStatus {
  if (ageMs == null || ageMs >= QUIET_MS) return 'unknown'
  return ageMs < 2 * 60_000 ? 'active' : 'stale'
}

/** Points are the organizer's to see; players never get this. A row shows the map through that team's eyes. */
export function Leaderboard({ gameId }: { gameId: string }) {
  const { t } = useTranslation()
  const { data: entries = [] } = useLeaderboard(gameId)
  const { data: locations = [] } = useTeamLocations(gameId)
  const leaderboardOpen = useWorkspaceStore((s) => s.leaderboardOpen)
  const toggleLeaderboard = useWorkspaceStore((s) => s.toggleLeaderboard)
  const impersonatedTeamId = useWorkspaceStore((s) => s.impersonatedTeamId)
  const impersonateTeam = useWorkspaceStore((s) => s.impersonateTeam)
  const now = useNow()

  const sorted = [...entries].sort((a, b) => b.points - a.points)
  const lastSeen = useMemo(() => lastSeenByTeam(locations), [locations])
  const { data: progress = [] } = useProgress(gameId)

  // Method of each team's most recent check-in, so an organizer can see at a
  // glance how a team is proving arrival.
  const teamLastMethod = useMemo(() => {
    const best = new Map<string, { method: CheckInMethod; at: string }>()
    for (const row of progress) {
      if (!row.checkInMethod || !row.checkedInAt) continue
      const current = best.get(row.teamId)
      if (!current || row.checkedInAt > current.at) {
        best.set(row.teamId, { method: row.checkInMethod, at: row.checkedInAt })
      }
    }
    return best
  }, [progress])

  return (
    <OverlayPanel
      data-testid="leaderboard"
      padding="none"
      className={cn(
        'absolute bottom-[calc(3.5rem+var(--map-inset-bottom,8rem))] left-2 z-20 flex max-h-[45%] flex-col overflow-hidden md:bottom-auto md:left-3 md:top-[var(--workspace-top)] md:max-h-[55%]',
        leaderboardOpen && 'w-[min(20rem,calc(100%-4.5rem))]',
      )}
    >
      <button
        type="button"
        data-testid="leaderboard-toggle"
        aria-expanded={leaderboardOpen}
        onClick={toggleLeaderboard}
        className="flex min-h-11 w-full shrink-0 cursor-pointer items-center gap-2 px-3 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted"
      >
        <Trophy size={16} className="shrink-0 text-muted-foreground" aria-hidden />
        <span className="flex-1 font-display text-base font-bold">{t('command.leaderboard.title')}</span>
        <ChevronDown size={16} className={cn('shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', leaderboardOpen && 'rotate-180')} aria-hidden />
      </button>

      {leaderboardOpen && (
        <div data-testid="leaderboard-list" className="min-h-0 overflow-y-auto border-t border-border pb-1">
          {sorted.length === 0 ? (
            <EmptyState density="compact" title={t('command.leaderboard.empty')} />
          ) : (
            sorted.map((entry, idx) => {
              const seen = lastSeen.get(entry.teamId)
              const ageMs = seen == null ? null : now - seen
              const signal = signalOf(ageMs)
              const minutes = Math.floor((ageMs ?? 0) / 60_000)
              const method = teamLastMethod.get(entry.teamId)?.method
              const viewing = impersonatedTeamId === entry.teamId
              return (
                <button
                  key={entry.teamId}
                  type="button"
                  data-testid="leaderboard-entry"
                  aria-pressed={viewing}
                  title={t('command.leaderboard.viewAs', { team: entry.teamName })}
                  onClick={() => impersonateTeam(viewing ? null : entry.teamId)}
                  className={cn(
                    'flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 text-left outline-none transition-colors focus-visible:bg-muted',
                    viewing ? 'bg-primary/10' : 'hover:bg-muted/60',
                  )}
                >
                  <span className="w-5 shrink-0 text-right font-display text-sm font-bold tabular-nums text-muted-foreground">{idx + 1}</span>
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{entry.teamName}</span>
                  {method && (
                    <CheckInMethodIcon
                      method={method}
                      className="h-3 w-3 shrink-0 text-muted-foreground"
                      data-testid={`leaderboard-method-${entry.teamId}`}
                    />
                  )}
                  <span
                    className={cn('h-1.5 w-1.5 shrink-0 rounded-full', locationSignalDotClass[signal])}
                    data-signal={signal}
                    title={`${t(locationSignalLabelKey[signal])}: ${ageMs == null ? t('command.leaderboard.noLocation') : minutes < 1 ? t('command.leaderboard.lastSeenNow') : t('command.leaderboard.lastSeen', { count: minutes })}`}
                  />
                  <span className="min-w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground" title={t('results.challengesCompleted', { count: entry.completedChallenges })}>
                    {t('command.team.done', { count: entry.completedChallenges })}
                  </span>
                  <span className="w-10 shrink-0 text-right font-display text-base font-bold tabular-nums">{entry.points}</span>
                </button>
              )
            })
          )}
        </div>
      )}
    </OverlayPanel>
  )
}

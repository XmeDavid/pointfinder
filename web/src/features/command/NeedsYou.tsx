import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronRight, Clock3 } from 'lucide-react'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { shortAge } from '@/components/status/shortAge'
import { useBases } from '@/hooks/queries/useBases'
import { useGame } from '@/hooks/queries/useGames'
import { useDashboardStats, useProgress, useUploadAttention } from '@/hooks/queries/useMonitoring'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useTeamLocations } from '@/hooks/queries/useTeamLocations'
import { useTeams } from '@/hooks/queries/useTeams'
import { useNow } from '@/hooks/ui/useNow'
import { useWorkspaceStore } from '@/stores/workspace'
import { teamsToCheck } from './attention'
import { UploadAttention } from './UploadAttention'

const SHOWN = 3

function useAttention(gameId: string) {
  const { data: game } = useGame(gameId)
  const { data: stats } = useDashboardStats(gameId)
  const { data: submissions } = useSubmissions(gameId)
  const { data: teams } = useTeams(gameId)
  const { data: locations } = useTeamLocations(gameId)
  const { data: progress } = useProgress(gameId)
  const { data: uploads = [] } = useUploadAttention(gameId)
  const now = useNow()
  const live = game?.status === 'live'
  const oldest = useMemo(() => submissions?.filter((s) => s.status === 'pending')
    .reduce((min, s) => Math.min(min, new Date(s.submittedAt).getTime()), Infinity) ?? Infinity, [submissions])
  const check = useMemo(() => (live ? teamsToCheck(teams ?? [], locations ?? [], progress ?? [], now) : []), [live, teams, locations, progress, now])
  return { waiting: stats?.pendingSubmissions ?? 0, oldestMs: oldest === Infinity ? null : now - oldest, check, uploads: uploads.length, loading: !stats }
}

/** What the organizer should look at before anything else. One calm line when there is nothing. */
export function NeedsYou({ gameId }: { gameId: string }) {
  const { t, i18n } = useTranslation()
  const { waiting, oldestMs, check, uploads, loading } = useAttention(gameId)
  const { data: bases = [] } = useBases(gameId)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const inspectTeam = useWorkspaceStore((s) => s.inspectTeam)
  const [all, setAll] = useState(false)
  if (loading) return null

  const age = (ms: number) => shortAge(ms, i18n.language)
  if (!waiting && !uploads && !check.length) {
    return (
      <p className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm text-muted-foreground" data-testid="needs-you-clear">
        <Check size={16} className="shrink-0 text-success" aria-hidden />
        {t('command.attention.clear')}
      </p>
    )
  }
  return (
    <section aria-labelledby="needs-you-title" data-testid="needs-you" className="max-h-[50%] shrink-0 overflow-y-auto border-b border-border pb-2 pt-3">
      <h2 id="needs-you-title" className="px-4 font-display text-base font-bold">{t('command.attention.title')}</h2>
      {waiting > 0 && (
        <Row onClick={() => setMode('review')} testId="needs-you-review"
          mark={<span className="grid h-6 w-6 place-items-center rounded-full bg-warning text-warning-foreground"><Clock3 size={14} strokeWidth={2.5} aria-hidden /></span>}
          title={t('mapPage.waiting', { count: waiting })}
          hint={oldestMs != null && t('command.attention.oldest', { age: age(oldestMs) })} />
      )}
      <UploadAttention gameId={gameId} />
      {(all ? check : check.slice(0, SHOWN)).map(({ team, quietMs, stuck }) => (
        <Row key={team.id} onClick={() => inspectTeam(team.id)} testId={`needs-you-${team.id}`}
          mark={<span className="h-3 w-3 rounded-full" style={{ backgroundColor: team.color }} />}
          title={team.name}
          hint={[
            stuck && t('command.attention.atBase', { age: age(stuck.ms), base: bases.find((b) => b.id === stuck.baseId)?.name ?? t('command.rescue.fallbackBase') }),
            quietMs && t('command.attention.lastSeen', { age: age(quietMs) }),
          ].filter(Boolean).join(' · ')} />
      ))}
      {check.length > SHOWN && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="min-h-11 w-full cursor-pointer px-4 text-left text-sm font-medium text-primary hover:underline md:min-h-8">
          {all ? t('command.attention.less') : t('command.attention.more', { count: check.length - SHOWN })}
        </button>
      )}
    </section>
  )
}

function Row({ mark, title, hint, testId, onClick }: { mark: React.ReactNode; title: string; hint?: React.ReactNode; testId: string; onClick: () => void }) {
  return (
    <button type="button" data-testid={testId} onClick={onClick} className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-1.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted">
      <span className="grid w-6 shrink-0 place-items-center">{mark}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{title}</span>
        {hint && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{hint}</span>}
      </span>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

/** The same thing in one line over the map of a phone, where the list itself is one tap away. */
export function NeedsYouStrip({ gameId, onOpen }: { gameId: string; onOpen: () => void }) {
  const { t } = useTranslation()
  const { waiting, check, uploads } = useAttention(gameId)
  const parts = [
    waiting > 0 && t('mapPage.waiting', { count: waiting }),
    uploads > 0 && t('command.uploads.summary', { count: uploads }),
    check.length > 0 && t('command.attention.toCheck', { count: check.length }),
  ].filter(Boolean)
  if (!parts.length) return null
  return (
    <OverlayPanel as="button" padding="none" data-testid="needs-you-strip" onClick={onOpen} className="flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-sm font-medium">
      <Clock3 size={16} className="shrink-0 text-warning" aria-hidden />
      <span className="min-w-0 flex-1">{parts.join(' · ')}</span>
      <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
    </OverlayPanel>
  )
}

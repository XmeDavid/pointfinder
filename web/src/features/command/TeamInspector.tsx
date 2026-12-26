import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { CheckCircle, ChevronDown, Eye, MapPin, Send, Unlock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { InspectorPanel } from '@/components/layout/InspectorPanel'
import { Trail, type TrailStop } from '@/components/progress/Trail'
import { CheckInMethodBadge, CheckInVerificationBadge, StatusBadge } from '@/components/status'
import { shortAge } from '@/components/status/shortAge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { useNow } from '@/hooks/ui/useNow'
import { useBases } from '@/hooks/queries/useBases'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useTeams } from '@/hooks/queries/useTeams'
import { useStages } from '@/hooks/queries/useStages'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useTeamLocations } from '@/hooks/queries/useTeamLocations'
import { useLeaderboard, useProgress } from '@/hooks/queries/useMonitoring'
import {
  useManualCheckIn,
  useMarkCompleted,
  useUnlockOverride,
} from '@/hooks/mutations/useRescueMutations'
import { getApiErrorMessage } from '@/lib/api/errors'
import { cn } from '@/lib/utils'
import { useWorkspaceStore } from '@/stores/workspace'
import type { TeamBaseProgress } from '@/types'
import { QuizReceipts } from '../quizzes/QuizReceipts'
import { lastSeenByTeam } from './attention'

type RescueAction = 'checkin' | 'unlock' | 'completed'

/** Bases the team has not reached say little one by one, so only the next few are listed. */
const UNVISITED_SHOWN = 3

export function TeamInspector({ gameId, disconnected }: { gameId: string; disconnected?: boolean }) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const isMobile = useIsMobile()
  const inspectedTeamId = useWorkspaceStore((s) => s.inspectedTeamId)
  const inspectTeam = useWorkspaceStore((s) => s.inspectTeam)
  const impersonatedTeamId = useWorkspaceStore((s) => s.impersonatedTeamId)
  const impersonateTeam = useWorkspaceStore((s) => s.impersonateTeam)
  const toggleNotificationSender = useWorkspaceStore((s) => s.toggleNotificationSender)

  const { data: teams = [] } = useTeams(gameId)
  const { data: bases = [] } = useBases(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: leaderboard = [] } = useLeaderboard(gameId)
  const { data: locations = [] } = useTeamLocations(gameId)
  const [openQuiz, setOpenQuiz] = useState('')

  const team = teams.find((item) => item.id === inspectedTeamId)
  const quizBases = bases.filter(base => challenges.some(host => host.id === base.fixedChallengeId && host.quizRef))
  const standing = leaderboard.find((entry) => entry.teamId === inspectedTeamId)
  const lastSeen = useMemo(() => lastSeenByTeam(locations), [locations]).get(inspectedTeamId ?? '')

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') inspectTeam(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inspectTeam])

  if (!team) return null
  const viewing = impersonatedTeamId === team.id

  return (
    <InspectorPanel
      data-testid="team-inspector"
      title={
        <>
          <span className="mr-2 inline-block h-3.5 w-3.5 rounded-full" style={{ backgroundColor: team.color }} aria-hidden="true" />
          {team.name}
        </>
      }
      subtitle={[
        `${standing?.points ?? 0} ${t('common.pts')}`,
        t('command.team.done', { count: standing?.completedChallenges ?? 0 }),
        lastSeen != null ? t('command.attention.lastSeen', { age: shortAge(now - lastSeen, i18n.language) }) : t('command.leaderboard.noLocation'),
      ].join(' · ')}
      onClose={() => inspectTeam(null)}
      closeButtonTestId="inspector-close"
      shape={isMobile ? 'sheet' : 'default'}
      className="min-h-0 flex-1"
      footer={
        <div className="flex gap-2">
          <Button type="button" variant="outline" className="h-11 min-w-0 flex-auto px-3 md:h-10" aria-pressed={viewing} onClick={() => impersonateTeam(viewing ? null : team.id)}>
            <Eye size={16} aria-hidden />
            <span className="truncate">{t(viewing ? 'command.leaderboard.viewAll' : 'command.team.view')}</span>
          </Button>
          <Button type="button" variant="outline" data-testid="send-message-btn" className="h-11 min-w-0 flex-auto px-3 md:h-10" onClick={toggleNotificationSender}>
            <Send size={16} aria-hidden />
            <span className="truncate">{t('command.stats.notify')}</span>
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {quizBases.map(base => (
          <section key={`${team.id}:${base.id}`} className="space-y-2">
            <Button variant="outline" className="h-auto min-h-11 w-full whitespace-normal md:min-h-10" aria-expanded={openQuiz === base.id} onClick={() => setOpenQuiz(openQuiz === base.id ? '' : base.id)}>
              {t('build.quiz.title')} · {base.name}
            </Button>
            {openQuiz === base.id && <QuizReceipts gameId={gameId} baseId={base.id} teamId={team.id} disconnected={disconnected} />}
          </section>
        ))}
        <TeamTrail key={team.id} gameId={gameId} teamId={team.id} />
        <Rescue key={`rescue:${team.id}`} gameId={gameId} teamId={team.id} quizBaseIds={quizBases.map((base) => base.id)} />
      </div>
    </InspectorPanel>
  )
}

/** The bases this team reached, in the order it reached them, then the ones still ahead. */
function TeamTrail({ gameId, teamId }: { gameId: string; teamId: string }) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const { data: bases = [] } = useBases(gameId)
  const { data: stages = [] } = useStages(gameId)
  const { data: progress = [] } = useProgress(gameId)
  const { data: submissions = [] } = useSubmissions(gameId)
  const selectSubmission = useWorkspaceStore((s) => s.selectSubmission)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const [showAll, setShowAll] = useState(false)

  const rows = new Map(progress.filter((row) => row.teamId === teamId).map((row) => [row.baseId, row]))
  const reached = bases
    .filter((base) => (rows.get(base.id)?.status ?? 'not_visited') !== 'not_visited')
    .sort((a, b) => (rows.get(a.id)?.checkedInAt ?? '').localeCompare(rows.get(b.id)?.checkedInAt ?? ''))
  const ahead = bases.filter((base) => !reached.includes(base))
  const shown = [...reached, ...(showAll ? ahead : ahead.slice(0, UNVISITED_SHOWN))]
  const closed = new Set(stages.filter((stage) => !stage.isActive).map((stage) => stage.id))
  if (bases.length === 0) return null

  const stops = shown.map((base): TrailStop => {
    const row = rows.get(base.id)
    const status = row?.status ?? 'not_visited'
    const waiting = status === 'submitted' && submissions.find((s) => s.teamId === teamId && s.baseId === base.id && s.status === 'pending')
    return {
      id: base.id,
      label: base.name,
      state: status === 'completed' ? 'done' : status !== 'not_visited' ? 'current' : base.stageId && closed.has(base.stageId) ? 'locked' : 'todo',
      hint: status !== 'not_visited' && [
        t(`status.baseProgress.${status}`),
        row?.checkedInAt && t('command.base.arrived', { age: shortAge(now - new Date(row.checkedInAt).getTime(), i18n.language) }),
      ].filter(Boolean).join(' · '),
      children: (
        <>
          {status !== 'not_visited' && row?.checkInMethod !== undefined && <CheckInProof row={row} />}
          {waiting && (
            <Button type="button" size="sm" className="mt-2 h-11 md:h-9" onClick={() => {
              selectSubmission(waiting.id)
              setMode('review')
            }}>
              {t('command.base.review', { count: 1 })}
            </Button>
          )}
        </>
      ),
    }
  })

  return (
    <section aria-labelledby="team-trail" data-testid="team-checkin-proof">
      <h3 id="team-trail" className="mb-3 font-display text-base font-bold">{t('command.team.bases')}</h3>
      <Trail
        label={t('command.team.bases')}
        stateLabels={{ done: t('status.baseProgress.completed'), current: t('command.team.underWay'), todo: t('status.baseProgress.not_visited'), locked: t('status.stage.closed') }}
        stops={stops}
      />
      {ahead.length > UNVISITED_SHOWN && (
        <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)} className="mt-2 min-h-11 cursor-pointer pl-9 text-left text-sm font-medium text-primary hover:underline md:min-h-8">
          {showAll ? t('command.attention.less') : t('command.team.moreBases', { count: ahead.length - UNVISITED_SHOWN })}
        </button>
      )}
    </section>
  )
}

function CheckInProof({ row }: { row: TeamBaseProgress }) {
  const { t } = useTranslation()
  const snapshot = row.teamPositionsSnapshot ?? []
  const claimed = row.verification === 'CLAIMED'
  const badges = (
    <>
      {row.checkInMethod && <CheckInMethodBadge method={row.checkInMethod} size="sm" />}
      {row.verification && <CheckInVerificationBadge verification={row.verification} size="sm" />}
    </>
  )
  const measured = [
    typeof row.proofDistanceM === 'number' && t('checkIn.proofDistance', { meters: Math.round(row.proofDistanceM) }),
    typeof row.proofAccuracyM === 'number' && t('checkIn.proofAccuracy', { meters: Math.round(row.proofAccuracyM) }),
  ].filter(Boolean).join(' · ')
  return (
    <div data-testid={`team-checkin-proof-${row.baseId}`} className="mt-1 space-y-1 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-1.5">{badges}</div>
      {measured && <p>{measured}</p>}
      {claimed && (
        <>
          <p className="font-medium">{t('checkIn.proofTeammates')}</p>
          {snapshot.length === 0 ? <p>{t('checkIn.proofNoSnapshot')}</p> : (
            <ul className="space-y-0.5">
              {snapshot.map((entry) => (
                <li key={entry.playerId} data-testid={`proof-teammate-${entry.playerId}`} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">{entry.displayName}</span>
                  <span className="shrink-0 tabular-nums">{typeof entry.distanceM === 'number' ? `${Math.round(entry.distanceM)} m` : '—'}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

/** What an organizer can do for a team that is stuck. Every one of these is written to the activity log. */
function Rescue({ gameId, teamId, quizBaseIds }: { gameId: string; teamId: string; quizBaseIds: string[] }) {
  const { t } = useTranslation()
  const { data: bases = [] } = useBases(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const manualCheckIn = useManualCheckIn(gameId)
  const markCompleted = useMarkCompleted(gameId)
  const unlockOverride = useUnlockOverride(gameId)
  const mutations = [manualCheckIn, markCompleted, unlockOverride]
  const [open, setOpen] = useState<RescueAction | null>(null)
  const [baseId, setBaseId] = useState('')
  const [challengeId, setChallengeId] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const error = mutations.find((m) => m.error)?.error
  const pending = mutations.some((m) => m.isPending)

  function toggle(action: RescueAction) {
    mutations.forEach((m) => m.reset())
    setDone(null)
    setBaseId('')
    setChallengeId('')
    setOpen(open === action ? null : action)
  }
  const succeeded = (message: string) => ({
    onSuccess: () => {
      setDone(message)
      setOpen(null)
    },
  })
  const baseSelect = (testId: string, options: typeof bases) => (
    <Select data-testid={testId} aria-label={t('command.rescue.fallbackBase')} className="h-11 md:h-10" value={baseId} onChange={(e) => { setBaseId(e.target.value); setChallengeId('') }}>
      <option value="">{t('command.rescue.selectBase')}</option>
      {options.map((base) => <option key={base.id} value={base.id}>{base.name}</option>)}
    </Select>
  )
  const confirm = (testId: string, disabled: boolean, onClick: () => void) => (
    <Button type="button" data-testid={testId} className="h-11 w-full md:h-10" disabled={disabled || pending} loading={pending} onClick={onClick}>
      {t('command.rescue.confirm')}
    </Button>
  )
  const hidden = bases.filter((base) => base.hidden)

  return (
    <section aria-labelledby="team-rescue" className="border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="team-rescue" className="font-display text-base font-bold">{t('command.rescue.title')}</h3>
        {done && <StatusBadge role="status" data-testid="rescue-feedback" tone="success" label={done} />}
      </div>
      <p className="text-xs text-muted-foreground">{t('command.rescue.hint')}</p>
      <div className="-mx-2 mt-1">
        <RescueSection testId="action-checkin" icon={<MapPin size={16} aria-hidden />} label={t('command.rescue.action.manualCheckIn')} open={open === 'checkin'} onToggle={() => toggle('checkin')}>
          {baseSelect('checkin-base-select', bases)}
          {confirm('checkin-confirm', !baseId, () => manualCheckIn.mutate({ teamId, baseId }, succeeded(t('command.rescue.done.checkIn'))))}
        </RescueSection>
        {hidden.length > 0 && (
          <RescueSection testId="action-unlock" icon={<Unlock size={16} aria-hidden />} label={t('command.rescue.action.unlockOverride')} open={open === 'unlock'} onToggle={() => toggle('unlock')}>
            {baseSelect('unlock-base-select', hidden)}
            {confirm('unlock-confirm', !baseId, () => unlockOverride.mutate({ teamId, baseId }, succeeded(t('command.rescue.done.unlock'))))}
          </RescueSection>
        )}
        <RescueSection testId="action-completed" icon={<CheckCircle size={16} aria-hidden />} label={t('command.rescue.action.markCompleted')} open={open === 'completed'} onToggle={() => toggle('completed')}>
          {baseSelect('completed-base-select', bases.filter((base) => !quizBaseIds.includes(base.id)))}
          {baseId && (
            <Select data-testid="completed-challenge-select" aria-label={t('command.rescue.challengeLabel')} className="h-11 md:h-10" value={challengeId} onChange={(e) => setChallengeId(e.target.value)}>
              <option value="">{t('command.rescue.selectChallenge')}</option>
              {challenges.filter((challenge) => !challenge.quizRef).map((challenge) => <option key={challenge.id} value={challenge.id}>{challenge.title}</option>)}
            </Select>
          )}
          {confirm('completed-confirm', !baseId || !challengeId, () => markCompleted.mutate({ teamId, baseId, request: { challengeId } }, succeeded(t('command.rescue.done.completed'))))}
        </RescueSection>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{getApiErrorMessage(error, t('common.serverError'))}</p>}
    </section>
  )
}

function RescueSection({ testId, icon, label, open, onToggle, children }: {
  testId: string
  icon: ReactNode
  label: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div>
      <button
        type="button"
        data-testid={testId}
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-sm font-medium outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted md:min-h-9"
      >
        <span className="text-muted-foreground">{icon}</span>
        <span className="flex-1">{label}</span>
        <ChevronDown size={16} aria-hidden className={cn('text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      {open && <div className="space-y-2 px-2 pb-3 pt-1">{children}</div>}
    </div>
  )
}

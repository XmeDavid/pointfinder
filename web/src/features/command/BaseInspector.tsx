import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, LifeBuoy } from 'lucide-react'
import { InspectorPanel } from '@/components/layout/InspectorPanel'
import {
  BaseProgressBadge,
  AnswerTypeBadge,
  NfcStatusBadge,
} from '@/components/status'
import { Button } from '@/components/ui/button'
import { useAssignments } from '@/hooks/queries/useAssignments'
import { useBases } from '@/hooks/queries/useBases'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useProgress } from '@/hooks/queries/useMonitoring'
import { useTeams } from '@/hooks/queries/useTeams'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useNow } from '@/hooks/ui/useNow'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { shortAge } from '@/components/status/shortAge'
import { resolveCheckInMethod } from '@/types/checkIn'
import { useWorkspaceStore } from '@/stores/workspace'
import type { BaseStatus } from '@/types'
import { RescueDialog } from './RescueDialog'
import { QuizReceipts } from '../quizzes/QuizReceipts'

const statusSortOrder: Record<BaseStatus, number> = {
  submitted: 0,
  checked_in: 1,
  rejected: 2,
  completed: 3,
  not_visited: 4,
}

export function BaseInspector({ gameId, disconnected }: { gameId: string; disconnected?: boolean }) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const isMobile = useIsMobile()
  const inspectedBaseId = useWorkspaceStore((s) => s.inspectedBaseId)
  const inspectBase = useWorkspaceStore((s) => s.inspectBase)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const selectChallenge = useWorkspaceStore((s) => s.selectChallenge)
  const selectSubmission = useWorkspaceStore((s) => s.selectSubmission)
  const inspectTeam = useWorkspaceStore((s) => s.inspectTeam)

  const { data: bases = [] } = useBases(gameId)
  const { data: teams = [] } = useTeams(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: assignments = [] } = useAssignments(gameId)
  const { data: progress = [] } = useProgress(gameId)
  const { data: submissions = [] } = useSubmissions(gameId)

  const [rescueOpen, setRescueOpen] = useState(false)

  const base = bases.find((b) => b.id === inspectedBaseId)

  const baseAssignments = useMemo(
    () => assignments.filter((a) => a.baseId === inspectedBaseId),
    [assignments, inspectedBaseId],
  )

  const baseChallenges = useMemo(() => {
    const challengeIds = [...new Set(baseAssignments.map((a) => a.challengeId))]
    return challenges.filter((c) => challengeIds.includes(c.id))
  }, [baseAssignments, challenges])

  const baseProgress = useMemo(
    () => progress.filter((p) => p.baseId === inspectedBaseId),
    [progress, inspectedBaseId],
  )

  const teamRows = useMemo(() => {
    return teams
      .map((team) => {
        const entry = baseProgress.find((p) => p.teamId === team.id)
        const status: BaseStatus = entry?.status ?? 'not_visited'
        const assignment = baseAssignments.find(
          (a) => !a.teamId || a.teamId === team.id,
        )
        const challenge = assignment
          ? challenges.find((c) => c.id === assignment.challengeId)
          : undefined
        return { team, status, entry, challenge }
      })
      .sort((a, b) => statusSortOrder[a.status] - statusSortOrder[b.status])
  }, [teams, baseProgress, baseAssignments, challenges])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') inspectBase(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inspectBase])

  function navigateToChallenge(challengeId: string) {
    setMode('build')
    selectChallenge(challengeId)
  }

  if (!base || !inspectedBaseId) return null

  const waiting = submissions.filter((s) => s.baseId === base.id && s.status === 'pending')
  const done = teamRows.filter((row) => row.status === 'completed').length
  // Named under a team only when teams do different things here.
  const challengesDiffer = new Set(teamRows.map((row) => row.challenge?.id)).size > 1

  return (
    <>
      <InspectorPanel
        data-testid="base-inspector"
        title={base.name}
        subtitle={[
          t('mapPage.teamsDone', { done, total: teams.length }),
          waiting.length > 0 && t('mapPage.waiting', { count: waiting.length }),
        ].filter(Boolean).join(' · ')}
        shape={isMobile ? 'sheet' : 'default'}
        className="min-h-0 flex-1"
        closeButtonTestId="base-inspector-close"
        onClose={() => inspectBase(null)}
        actions={resolveCheckInMethod(base.checkInMethod) === 'NFC' && !base.nfcLinked && <NfcStatusBadge status="missing" />}
        footer={
          <Button type="button" variant="outline" className="h-11 w-full md:h-10" onClick={() => setRescueOpen(true)} data-testid="base-inspector-rescue">
            <LifeBuoy size={16} aria-hidden />
            {t('command.rescue.title')}
          </Button>
        }
      >
        <div className="space-y-5">
          {waiting.length > 0 && (
            <Button type="button" className="h-11 w-full md:h-10" data-testid="base-inspector-review" onClick={() => {
              selectSubmission(waiting[0].id)
              setMode('review')
            }}>
              {t('command.base.review', { count: waiting.length })}
            </Button>
          )}
          {challenges.some(host => host.id === base.fixedChallengeId && host.quizRef) && <QuizReceipts key={base.id} gameId={gameId} baseId={base.id} disconnected={disconnected} />}
          <section aria-labelledby="base-teams">
            <h3 id="base-teams" className="font-display text-base font-bold">{t('command.stats.teams')}</h3>
            <ul className="-mx-2 mt-1">
              {teamRows.map(({ team, status, entry, challenge }) => (
                <li key={team.id}>
                  <button type="button" onClick={() => inspectTeam(team.id)} className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: team.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{team.name}</span>
                      {(entry?.checkedInAt || (challengesDiffer && challenge)) && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {[
                            entry?.checkedInAt && t('command.base.arrived', { age: shortAge(now - new Date(entry.checkedInAt).getTime(), i18n.language) }),
                            challengesDiffer && challenge?.title,
                          ].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                    <BaseProgressBadge status={status} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="base-challenges">
            <h3 id="base-challenges" className="font-display text-base font-bold">{t('command.base.challenges')}</h3>
            {baseChallenges.length === 0 ? (
              <p className="mt-1 text-sm text-muted-foreground">{t('mapPage.noChallenge')}</p>
            ) : (
              <ul className="-mx-2 mt-1">
                {baseChallenges.map((challenge) => (
                  <li key={challenge.id}>
                    <button type="button" onClick={() => navigateToChallenge(challenge.id)} className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium [overflow-wrap:anywhere]">{challenge.title}</span>
                        <span className="block text-xs text-muted-foreground">{challenge.points} {t('common.pts')}</span>
                      </span>
                      <AnswerTypeBadge answerType={challenge.answerType} />
                      <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </InspectorPanel>

      {rescueOpen && (
        <RescueDialog
          gameId={gameId}
          baseId={inspectedBaseId}
          baseHidden={base.hidden}
          onClose={() => setRescueOpen(false)}
        />
      )}
    </>
  )
}

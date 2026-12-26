import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { getApiErrorMessage, getApiValidationErrors } from '@/lib/api/errors'
import { readinessTargets } from '@/lib/api/readiness'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { useDeleteAssignment } from '@/hooks/mutations/useAssignmentMutations'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { useLaunchGame } from '@/hooks/mutations/useGameMutations'
import { useWorkspaceStore, type DrawerTab } from '@/stores/workspace'
import { useBases } from '@/hooks/queries/useBases'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useTeams } from '@/hooks/queries/useTeams'
import { resolveCheckInMethod } from '@/types/checkIn'
import { readinessSteps, type ReadinessStepId } from './readinessSteps'
import { ReadinessPanel } from './ReadinessPanel'
import { useReadinessChecks, type ReadinessCheck } from './useReadinessChecks'

/**
 * Wires the launch checklist to the workspace: the readiness queries, the
 * expanded flag in the store, the editors a blocker opens, and the status
 * mutation. The server stays the authority on going live; the workspace only
 * switches to command mode once the mutation succeeded.
 */
export default function ReadinessIndicator({
  gameId,
  gameStatus,
  compact = false,
}: {
  gameId: string
  gameStatus?: string
  /** One line under an open editor; its button leads back to the whole checklist. */
  compact?: boolean
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { checks, legacyNote, legacyChoiceNote, status, retry } = useReadinessChecks(!gameStatus || gameStatus === 'setup' ? gameId : '')
  const { data: bases = [] } = useBases(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: teams = [] } = useTeams(gameId)
  const steps = readinessSteps(checks, {
    bases: bases.length,
    challenges: challenges.length,
    teams: teams.length,
    tags: bases.filter((base) => resolveCheckInMethod(base.checkInMethod) === 'NFC').length,
  })
  const expanded = useWorkspaceStore((s) => s.readinessExpanded)
  const setReadinessExpanded = useWorkspaceStore((s) => s.setReadinessExpanded)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const drawerOpen = useWorkspaceStore((s) => s.drawerOpen)
  const updateStatus = useLaunchGame(gameId)
  const deleteAssignment = useDeleteAssignment(gameId)
  const [invalidLink, setInvalidLink] = useState<string | null>(null)

  function openCheck({ issue, quizBaseId }: ReadinessCheck) {
    if (quizBaseId) {
      setMode('build')
      useWorkspaceStore.getState().selectBase(quizBaseId)
      useWorkspaceStore.getState().openDrawer('bases')
      return
    }
    if (!issue) return
    const workspace = useWorkspaceStore.getState()
    const { entityId, params } = issue
    setMode('build')
    switch (readinessTargets[issue.code]) {
      case 'command': void queryClient.invalidateQueries({ queryKey: ['game', gameId] }); setMode('command'); break
      case 'personalGames':
      case 'orgGames':
        useWorkspaceContext.getState().setActive(issue.code === 'orgLiveLimit' && entityId
          ? { type: 'org', orgId: entityId, orgName: params.name } : { type: 'personal' })
        navigate('/dashboard?view=organize'); break
      case 'recheck': void retry(); break
      case 'route': workspace.selectChallenge(params.challengeId); break
      case 'assignment': deleteAssignment.reset(); setInvalidLink(entityId); break
      case 'base': workspace.selectBase(entityId); workspace.openDrawer('bases'); break
      case 'challenge': workspace.selectChallenge(entityId); workspace.openDrawer('challenges'); break
      case 'team': workspace.selectTeam(entityId); workspace.openDrawer('teams'); break
      case 'bases': workspace.selectBase(null); workspace.openDrawer('bases'); break
      case 'challenges': workspace.selectChallenge(null); workspace.openDrawer('challenges'); break
      case 'teams': workspace.selectTeam(null); workspace.openDrawer('teams'); break
    }
  }

  function openStep(step: ReadinessStepId) {
    const workspace = useWorkspaceStore.getState()
    if (step === 'rules') return workspace.setSettingsPanelOpen(true)
    const tab: DrawerTab = step === 'places' ? 'bases' : step === 'tags' ? 'nfc' : step
    // The step stands for the whole list, not for the item opened last.
    workspace.selectBase(null)
    workspace.openDrawer(tab)
  }

  function toggle(open: boolean) {
    setReadinessExpanded(open)
    if (compact) useWorkspaceStore.getState().closeDrawer()
  }

  const goLive = useCallback(() => {
    // Opening an editor meanwhile replaces this checklist; the promise still settles, a mutate callback would not.
    updateStatus.mutateAsync().then(() => setMode('command'), () => undefined)
  }, [updateStatus, setMode])

  // Only show in setup mode -- hide when game is live or ended
  if (gameStatus && gameStatus !== 'setup') return null
  // While the panel slides away the full checklist is already back beside the map.
  if (compact && !drawerOpen) return null

  return (
    <>
      <ReadinessPanel
        status={status}
        steps={steps}
        blockers={checks}
        legacyNote={legacyNote}
        legacyChoiceNote={legacyChoiceNote}
        expanded={expanded}
        onToggle={toggle}
        onOpenStep={openStep}
        compact={compact}
        onOpenCheck={openCheck}
        onRetry={retry}
        onGoLive={goLive}
        launching={updateStatus.isPending}
        launchError={
          updateStatus.isError ? (getApiValidationErrors(updateStatus.error).readinessCode
            ? t('readiness.changed') : getApiErrorMessage(updateStatus.error, t('build.compose.launchFailed'))) : null
        }
      />
      {invalidLink && <ConfirmDeleteDialog open title={t('assignments.deleteConfirmTitle')}
        description={deleteAssignment.isError ? getApiErrorMessage(deleteAssignment.error, t('common.unknownError'))
          : t('readiness.issues.invalidLink', { assignment: invalidLink })}
        onCancel={() => setInvalidLink(null)}
        onConfirm={() => { if (!deleteAssignment.isPending) deleteAssignment.mutate(invalidLink, { onSuccess: () => setInvalidLink(null) }) }} />}
    </>
  )
}

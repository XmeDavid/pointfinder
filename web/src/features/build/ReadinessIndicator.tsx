import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { getApiErrorMessage, getApiValidationErrors } from '@/lib/api/errors'
import { readinessKey, readinessTargets } from '@/lib/api/readiness'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { useDeleteAssignment } from '@/hooks/mutations/useAssignmentMutations'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { useUpdateGameStatus } from '@/hooks/mutations/useGameMutations'
import { useWorkspaceStore } from '@/stores/workspace'
import { ReadinessPanel } from './ReadinessPanel'
import { useReadinessChecks, type ReadinessCheck } from './useReadinessChecks'

/**
 * Wires the go-live pill to the workspace: the readiness queries, the
 * expanded flag in the store, the editors a blocker opens, and the status
 * mutation. The server stays the authority on going live; the workspace only
 * switches to command mode once the mutation succeeded.
 */
export default function ReadinessIndicator({
  gameId,
  gameStatus,
}: {
  gameId: string
  gameStatus?: string
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { checks, total, legacyNote, legacyChoiceNote, status, retry } = useReadinessChecks(!gameStatus || gameStatus === 'setup' ? gameId : '')
  const expanded = useWorkspaceStore((s) => s.readinessExpanded)
  const setReadinessExpanded = useWorkspaceStore((s) => s.setReadinessExpanded)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const updateStatus = useUpdateGameStatus(gameId)
  const deleteAssignment = useDeleteAssignment(gameId)
  const [invalidLink, setInvalidLink] = useState<string | null>(null)

  function openCheck({ issue }: ReadinessCheck) {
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

  const goLive = useCallback(() => {
    updateStatus.mutate(
      { status: 'live' },
      {
        onSuccess: () => setMode('command'),
        // The server saw something this pill did not; refresh what it checks so
        // the blocker shows up instead of a stale "ready".
        onError: () => {
          void queryClient.invalidateQueries({ queryKey: readinessKey(gameId) })
        },
      },
    )
  }, [updateStatus, setMode, queryClient, gameId])

  // Only show in setup mode -- hide when game is live or ended
  if (gameStatus && gameStatus !== 'setup') return null

  return (
    <>
      <ReadinessPanel
        status={status}
        blockers={checks}
        total={total}
        legacyNote={legacyNote}
        legacyChoiceNote={legacyChoiceNote}
        expanded={expanded}
        onToggle={setReadinessExpanded}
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

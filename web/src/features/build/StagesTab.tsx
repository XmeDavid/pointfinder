import { ListDetailLayout } from '@/components/layout/ListDetailLayout'
import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useStages } from '@/hooks/queries/useStages'
import { useBases } from '@/hooks/queries/useBases'
import { useAssignments } from '@/hooks/queries/useAssignments'
import { useGame } from '@/hooks/queries/useGames'
import { StageStateBadge } from '@/components/status'
import { useWorkspaceStore } from '@/stores/workspace'
import type { Stage } from '@/types/stage'
import type { Base } from '@/types/base'
import type { Assignment } from '@/types/assignment'
import { ContentList, ContentRow } from './ContentList'
import StageDetail from './StageDetail'

function useStageSubtitle(
  stage: Stage,
  bases: Base[],
  assignments: Assignment[],
) {
  const { t } = useTranslation()
  return useMemo(() => {
    const stageBases = bases.filter((b) => stage.baseIds.includes(b.id))
    const baseIds = new Set(stageBases.map((b) => b.id))
    const challengeIds = new Set(
      assignments
        .filter((a) => baseIds.has(a.baseId))
        .map((a) => a.challengeId),
    )

    const baseText = t('build.stage.bases', { count: stageBases.length })
    const challengeText = t('build.baseSubtitle.challenges', { count: challengeIds.size })
    return `${baseText} \u00B7 ${challengeText}`
  }, [stage.baseIds, bases, assignments, t])
}

function useTransitionSummary(stage: Stage, bases: Base[]) {
  const { t } = useTranslation()
  return useMemo(() => {
    if (stage.transitionType === 'scheduled' && stage.scheduledAt) {
      const time = new Date(stage.scheduledAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
      return t('build.stageTransition.scheduled', { time })
    }
    if (stage.transitionType === 'trigger' && stage.triggerBaseId) {
      const base = bases.find((b) => b.id === stage.triggerBaseId)
      return t('build.stageTransition.trigger', { base: base?.name ?? t('build.unknownBase') })
    }
    return t('build.stageTransition.manual')
  }, [stage.transitionType, stage.scheduledAt, stage.triggerBaseId, bases, t])
}

function StageRow({ stage, position, selected, onSelect, bases, assignments, showState }: {
  stage: Stage
  position: number
  selected: boolean
  onSelect: () => void
  bases: Base[]
  assignments: Assignment[]
  /** During the event the list says which stages teams can already see. */
  showState: boolean
}) {
  const subtitle = useStageSubtitle(stage, bases, assignments)
  const transition = useTransitionSummary(stage, bases)
  return (
    <ContentRow
      data-testid={`stage-item-${stage.id}`}
      selected={selected}
      onSelect={onSelect}
      lead={
        <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-border font-display text-sm font-bold tabular-nums text-foreground">
          {position}
        </span>
      }
      title={stage.name}
      trailing={showState && <StageStateBadge stage={stage} size="sm" />}
      meta={<><span>{subtitle}</span><span>· {transition}</span></>}
    />
  )
}

export default function StagesTab({ gameId, newAction }: { gameId: string; newAction?: ReactNode }) {
  const { t } = useTranslation()
  const { data: game } = useGame(gameId)
  const { data: stagesData } = useStages(gameId)
  const { data: basesData } = useBases(gameId)
  const { data: assignmentsData } = useAssignments(gameId)

  const selectedStageId = useWorkspaceStore((s) => s.selectedStageId)
  const selectStage = useWorkspaceStore((s) => s.selectStage)

  const stages = useMemo(
    () =>
      (stagesData ?? []).slice().sort((a, b) => a.orderIndex - b.orderIndex),
    [stagesData],
  )

  const bases = basesData ?? []
  const assignments = assignmentsData ?? []

  return (
    <ListDetailLayout
      data-testid="stages-tab"
      heading={stages.length > 0 ? t('build.list.stages', { count: stages.length }) : t('build.drawer.stages')}
      action={newAction}
      selected={!!selectedStageId}
      onBack={() => selectStage(null)}
      backLabel={t('build.panel.back', { section: t('build.drawer.stages') })}
      list={
        <ContentList empty={stages.length === 0 && t('build.noStagesYet')} emptyHint={t('build.list.stagesHint')}>
          {stages.map((stage, index) => (
            <StageRow
              key={stage.id}
              stage={stage}
              position={index + 1}
              selected={selectedStageId === stage.id}
              onSelect={() => selectStage(stage.id)}
              bases={bases}
              assignments={assignments}
              showState={game?.status !== undefined && game.status !== 'setup'}
            />
          ))}
        </ContentList>
      }
    >
      {selectedStageId && <StageDetail stageId={selectedStageId} gameId={gameId} />}
    </ListDetailLayout>
  )
}

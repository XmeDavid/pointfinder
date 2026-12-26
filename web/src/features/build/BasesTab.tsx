import { ListDetailLayout } from '@/components/layout/ListDetailLayout'
import { useState, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useWorkspaceStore } from '@/stores/workspace'
import { useBases } from '@/hooks/queries/useBases'
import { useGame } from '@/hooks/queries/useGames'
import { BaseSequenceBadge } from '@/components/status/BaseSequenceBadge'
import { Button } from '@/components/ui/button'
import { BaseRouteEditor } from './BaseRouteEditor'
import { AssignmentGrid } from './assignments/AssignmentGrid'
import { useAssignments } from '@/hooks/queries/useAssignments'
import { SearchInput } from '@/components/data/SearchInput'
import { QuickFilters } from '@/components/data/QuickFilters'
import { useStages } from '@/hooks/queries/useStages'
import { useTags } from '@/hooks/queries/useTags'
import { BaseDetail } from './BaseDetail'
import type { Base, Assignment } from '@/types'
import { ContentList, ContentRow } from './ContentList'
import { SetupPin } from './SetupPin'
import { needsTag } from './readinessSteps'
import { anyRouteEnforced, baseRouteGroups } from './baseRoutes'

interface BasesTabProps {
  newAction?: ReactNode
  autoLinkAction?: ReactNode
  autoLinkFeedback?: ReactNode
  gameId: string
}

function getBaseSubtitle(
  base: Base,
  assignments: Assignment[],
  t: TFunction,
): string {
  const baseAssignments = assignments.filter((a) => a.baseId === base.id)
  if (baseAssignments.length === 0) return ''

  const challenges = t('build.baseSubtitle.challenges', {
    count: new Set(baseAssignments.map((a) => a.challengeId)).size,
  })

  const allGlobal = baseAssignments.every((a) => !a.teamId)
  if (allGlobal) return t('build.baseSubtitle.allTeams', { challenges })

  const teamSpecificCount = new Set(
    baseAssignments.filter((a) => a.teamId).map((a) => a.teamId),
  ).size
  return t('build.baseSubtitle.teamSpecific', {
    challenges,
    count: teamSpecificCount,
  })
}

function BaseRow({ base, selected, onSelect, assignments, numbered }: {
  base: Base
  selected: boolean
  onSelect: () => void
  assignments: Assignment[]
  numbered: boolean
}) {
  const { t } = useTranslation()
  const challenges = getBaseSubtitle(base, assignments, t) || t(base.fixedChallengeId ? 'build.assignments.pickerPinned' : 'build.assignments.unassigned')
  return (
    <ContentRow
      data-testid={`base-item-${base.id}`}
      selected={selected}
      onSelect={onSelect}
      lead={<SetupPin base={base} />}
      title={base.name}
      trailing={numbered && <BaseSequenceBadge sequenceNumber={base.sequenceNumber} />}
      missing={needsTag(base) ? t('build.list.noTag') : undefined}
      meta={[challenges, base.hidden && t('build.editor.hidden')].filter(Boolean).join(' · ')}
    />
  )
}

export function BasesTab({
  gameId,
  newAction,
  autoLinkAction,
  autoLinkFeedback,
}: BasesTabProps) {
  const { t } = useTranslation()
  const selectedBaseId = useWorkspaceStore((s) => s.selectedBaseId)
  const selectBase = useWorkspaceStore((s) => s.selectBase)

  const { data: game } = useGame(gameId)
  const [arranging, setArranging] = useState(false)
  const routeEditorRequested = useWorkspaceStore((s) => s.routeEditorRequested)
  const clearRouteEditorRequest = useWorkspaceStore((s) => s.clearRouteEditorRequest)
  const [gridOpen, setGridOpen] = useState(false)
  const { data: bases = [], isLoading, isError, refetch } = useBases(gameId)
  const { data: assignments = [] } = useAssignments(gameId)

  const [search, setSearch] = useState('')
  const { data: stagesData } = useStages(gameId)
  const stages = useMemo(() => stagesData ?? [], [stagesData])
  const { data: tags = [] } = useTags(gameId)
  // Quick filters: one stage (or "no stage") and any of the chosen tags.
  const [stageFilter, setStageFilter] = useState<string[]>([])
  const [tagFilter, setTagFilter] = useState<string[]>([])

  // OW-40: each stage is its own route with its own order setting; the bases
  // without a stage follow the game's setting.
  const routeEnforced = anyRouteEnforced(game, stagesData)
  const routes = useMemo(
    () => baseRouteGroups(bases, stages, Boolean(game?.enforceBaseOrder)),
    [bases, stages, game?.enforceBaseOrder],
  )
  const orderedBases = useMemo(
    () => (routeEnforced ? routes.flatMap((r) => r.bases) : bases),
    [routeEnforced, routes, bases],
  )
  // Settings and the stage editor ask for the route editor directly; the
  // request stands until the editor closes or the drawer leaves this tab (see the store).
  const canArrange = routeEnforced && game?.status === 'setup' && !isLoading && !isError && bases.length >= 2
  const closeRouteEditor = () => {
    setArranging(false)
    clearRouteEditorRequest()
  }

  // Stage membership comes from the stage's own base list: the server derives
  // it from Base.stageId, and the stages query is the one a stage change
  // invalidates, so it cannot lag behind a stale bases cache.
  const stageOf = useMemo(() => {
    const map = new Map<string, string>()
    for (const stage of stages)
      for (const id of stage.baseIds) map.set(id, stage.id)
    return map
  }, [stages])
  const stageOptions = useMemo(() => {
    if (stages.length === 0) return []
    const ordered = [...stages]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((s) => ({ id: s.id, label: s.name }))
    const unstaged = bases.some((b) => !stageOf.has(b.id))
    return unstaged
      ? [...ordered, { id: 'none', label: t('build.filters.noStage') }]
      : ordered
  }, [stages, bases, stageOf, t])
  const tagOptions = useMemo(
    () =>
      tags.map((tag) => ({ id: tag.id, label: tag.label, color: tag.color })),
    [tags],
  )
  // A chosen stage or tag that no longer exists (deleted, or the last unstaged
  // base got a stage) stops filtering instead of emptying the list with no
  // pressed chip to clear.
  const activeStage = useMemo(
    () => stageFilter.filter((id) => stageOptions.some((o) => o.id === id)),
    [stageFilter, stageOptions],
  )
  const activeTags = useMemo(
    () => tagFilter.filter((id) => tagOptions.some((o) => o.id === id)),
    [tagFilter, tagOptions],
  )
  const filtersActive = activeStage.length > 0 || activeTags.length > 0

  const filteredBases = useMemo(() => {
    const q = search.trim().toLowerCase()
    const stage = activeStage[0]
    return orderedBases.filter((b) => {
      if (q && !b.name.toLowerCase().includes(q)) return false
      if (stage === 'none' && stageOf.has(b.id)) return false
      if (stage && stage !== 'none' && stageOf.get(b.id) !== stage) return false
      if (
        activeTags.length > 0 &&
        !activeTags.some((id) => b.tagIds?.includes(id))
      )
        return false
      return true
    })
  }, [orderedBases, search, activeStage, stageOf, activeTags])

  const routeEditorOpen = routeEnforced && (arranging || (routeEditorRequested && canArrange))
  // Route headings help once more than one route shows in the list at a time.
  const grouped = routeEnforced && routes.length > 1 && activeStage.length === 0

  if (routeEditorOpen) {
    return (
      <BaseRouteEditor
        gameId={gameId}
        bases={orderedBases}
        routes={routes}
        editable={game?.status === 'setup'}
        onClose={closeRouteEditor}
      />
    )
  }
  if (gridOpen) {
    return (
      <AssignmentGrid
        gameId={gameId}
        bases={orderedBases}
        editable={game?.status !== 'ended'}
        onClose={() => setGridOpen(false)}
      />
    )
  }

  const row = (base: Base, numbered: boolean) => (
    <BaseRow
      key={base.id}
      base={base}
      selected={selectedBaseId === base.id}
      onSelect={() => selectBase(base.id)}
      assignments={assignments}
      numbered={numbered}
    />
  )

  return (
    <ListDetailLayout
      heading={bases.length > 0 ? t('build.stage.bases', { count: bases.length }) : t('build.drawer.bases')}
      action={newAction}
      selected={!!selectedBaseId}
      onBack={() => selectBase(null)}
      backLabel={t('build.panel.back', { section: t('build.drawer.bases') })}
      list={
        <>
          <div className="flex shrink-0 flex-wrap gap-2 px-3 pt-3 empty:hidden">
            {routeEnforced && (
              <Button
                variant="outline"
                className="min-h-11 flex-1"
                data-testid="arrange-route-btn"
                disabled={!canArrange}
                onClick={() => {
                  selectBase(null)
                  setArranging(true)
                }}
              >
                {t('baseOrder.route')}
              </Button>
            )}
            <Button
              variant="outline"
              className="min-h-11 flex-1"
              data-testid="assignment-grid-btn"
              disabled={isLoading || isError || bases.length === 0}
              onClick={() => {
                selectBase(null)
                setGridOpen(true)
              }}
            >
              {t('build.assignments.open')}
            </Button>
            {autoLinkAction}
            {routeEnforced && game?.status !== 'setup' && (
              <p className="w-full text-xs text-muted-foreground">
                {t('baseOrder.setupOnly')}
              </p>
            )}
          </div>
          {autoLinkFeedback}
          <div className="shrink-0 border-b border-border p-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={t('build.searchBases')}
              debounceMs={150}
            />
            <QuickFilters
              className="mt-2"
              groups={[
                {
                  id: 'stage',
                  label: t('build.filters.stage'),
                  mode: 'single',
                  options: stageOptions,
                  value: activeStage,
                  onChange: setStageFilter,
                },
                {
                  id: 'tag',
                  label: t('build.filters.tags'),
                  mode: 'multi',
                  options: tagOptions,
                  value: activeTags,
                  onChange: setTagFilter,
                },
              ]}
            />
          </div>

          <ContentList
            data-testid="base-list"
            loading={isLoading}
            failed={isError}
            onRetry={() => void refetch()}
            empty={filteredBases.length === 0 && t(bases.length === 0 ? 'build.noBasesYet' : filtersActive ? 'bases.noResults' : 'build.searchBasesEmpty')}
            emptyHint={bases.length === 0 ? t('build.list.basesHint') : undefined}
          >
            {!grouped && filteredBases.map((base) => row(base, routeEnforced))}
            {grouped && routes.map((route) => {
              const visible = route.bases.filter((b) => filteredBases.includes(b))
              if (visible.length === 0) return null
              return (
                <section key={route.key} aria-labelledby={`base-route-${route.key}`} data-testid={`base-route-group-${route.key}`}>
                  <h3 id={`base-route-${route.key}`} className="flex items-baseline justify-between gap-2 px-2.5 pb-1 pt-4 text-sm font-semibold text-foreground">
                    <span className="min-w-0 truncate">{route.name ?? t('baseOrder.noStageRoute')}</span>
                    <span className="shrink-0 text-xs font-normal text-muted-foreground">
                      {t(route.enforced ? 'baseOrder.inOrder' : 'baseOrder.anyOrder')}
                    </span>
                  </h3>
                  {visible.map((base) => row(base, route.enforced))}
                </section>
              )
            })}
          </ContentList>
        </>
      }
    >
      {selectedBaseId && <BaseDetail baseId={selectedBaseId} gameId={gameId} />}
    </ListDetailLayout>
  )
}

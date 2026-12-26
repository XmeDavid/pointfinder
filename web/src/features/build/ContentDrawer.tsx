import { useState, useEffect, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useIsMutating } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { getApiErrorMessage } from '@/lib/api/errors'
import { Plus, Shuffle, X } from 'lucide-react'
import { useWorkspaceStore, type DrawerTab } from '@/stores/workspace'
import { useCreateChallenge } from '@/hooks/mutations/useChallengeMutations'
import { useCreateTeam } from '@/hooks/mutations/useTeamMutations'
import { useCreateStage } from '@/hooks/mutations/useStageMutations'
import { useSetAssignments } from '@/hooks/mutations/useAssignmentMutations'
import { useGame } from '@/hooks/queries/useGames'
import { useStages } from '@/hooks/queries/useStages'
import { anyRouteEnforced } from './baseRoutes'
import { useBases } from '@/hooks/queries/useBases'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useAssignments } from '@/hooks/queries/useAssignments'
import { SlideDrawer } from '@/components/layout/SlideDrawer'
import { BasesTab } from './BasesTab'
import { ChallengesTab } from './ChallengesTab'
import { TeamsTab } from './TeamsTab'
import StagesTab from './StagesTab'
import { NfcTagsManager } from './NfcTagsPage'
import { ResourceBrowser } from '@/features/org/ResourceBrowser'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { CONTENT_SECTIONS } from './contentSections'
import { SectionChooser } from './SectionChooser'
import { useToast } from '@/hooks/useToast'
import { cn } from '@/lib/utils'


interface ContentDrawerProps {
  gameId: string
  onCreateBase: () => void
  /** Stays under every section, such as what is left before going live. */
  footer?: ReactNode
}

/** Wider only where the work needs it: the rich challenge editor, and a table of bases by teams. */
const PANEL_WIDTH =
  'md:w-[24rem] lg:w-[27rem] lg:has-[[data-panel=editor]]:w-[36rem] xl:has-[[data-panel=editor]]:w-[42rem] md:has-[[data-panel=table]]:w-[min(64rem,80%)]'

export function ContentDrawer({ gameId, onCreateBase, footer }: ContentDrawerProps) {
  const { t } = useTranslation()
  const drawerOpen = useWorkspaceStore((s) => s.drawerOpen)
  const drawerTab = useWorkspaceStore((s) => s.drawerTab)
  const tabStrip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    tabStrip.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [drawerTab, drawerOpen])
  // Settings take the same place beside the map; whichever opened last is the one shown.
  const settingsOpen = useWorkspaceStore((s) => s.settingsPanelOpen)
  const setDrawerTab = useWorkspaceStore((s) => s.setDrawerTab)
  const closeDrawer = useWorkspaceStore((s) => s.closeDrawer)

  const createChallenge = useCreateChallenge(gameId)
  const createTeam = useCreateTeam(gameId)
  const createStage = useCreateStage(gameId)
  const toast = useToast()
  const setAssignments = useSetAssignments(gameId)
  const [autoAssignError, setAutoAssignError] = useState<string | null>(null)
  const writingAssignments =
    useIsMutating({ mutationKey: ['assignments', 'set'] }) > 0

  const { data: game } = useGame(gameId)
  const { data: stagesData } = useStages(gameId)
  // Any enforced route, the game's or a stage's, freezes base structure after setup.
  const baseRouteLocked = anyRouteEnforced(game, stagesData) && game?.status !== 'setup'
  const { data: bases = [] } = useBases(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  // Keep the query alive so child tabs share the cache
  const { data: assignments = [] } = useAssignments(gameId)

  const currentTabMeta = CONTENT_SECTIONS.find((s) => s.key === drawerTab)
  // OW-36: a phone gets one section chooser instead of a crowded tab strip.
  const isMobile = useIsMobile()

  const handleNew = () => {
    switch (drawerTab) {
      case 'bases':
        if (baseRouteLocked) return
        closeDrawer()
        onCreateBase()
        break
      case 'challenges':
        createChallenge.mutate(
          {
            title: `${t('build.editor.newChallenge')} ${challenges.length + 1}`,
            description: '',
            content: '',
            completionContent: '',
            answerType: 'none',
            autoValidate: false,
            points: 0,
            locationBound: false,
          },
          {
            onSuccess: (created) =>
              useWorkspaceStore.getState().selectChallenge(created.id),
          },
        )
        break
      case 'teams':
        createTeam.mutate(
          { name: `Team ${Date.now().toString(36).slice(-4).toUpperCase()}` },
          { onSuccess: (created) => useWorkspaceStore.getState().selectTeam(created.id) },
        )
        break
      case 'stages':
        createStage.mutate(
          {
            name: t('build.stage.defaultName', { number: (stagesData?.length ?? 0) + 1 }),
            transitionType: 'manual',
          },
          {
            onSuccess: (created) => useWorkspaceStore.getState().selectStage(created.id),
            onError: (error) => toast.error(t('build.stage.createFailed', { err: getApiErrorMessage(error, t('common.unknownError')) })),
          },
        )
        break
    }
  }

  const handleAutoAssign = () => {
    // An "all teams" challenge waits at exactly one base and a base carries one
    // such challenge, so auto-assign pairs the bases that have nothing yet with
    // the challenges nobody uses, in order. Existing assignments (including
    // per-team ones and fixed challenges) are kept as they are.
    const assignedBases = new Set(assignments.map((a) => a.baseId))
    const usedChallenges = new Set(assignments.map((a) => a.challengeId))
    for (const base of bases)
      if (base.fixedChallengeId) usedChallenges.add(base.fixedChallengeId)
    const openBases = bases.filter(
      (base) => !assignedBases.has(base.id) && !base.fixedChallengeId,
    )
    const openChallenges = challenges.filter(
      (challenge) => !usedChallenges.has(challenge.id),
    )
    const pairs = openBases.slice(0, openChallenges.length).map((base, i) => ({
      gameId,
      baseId: base.id,
      challengeId: openChallenges[i].id,
    }))
    if (pairs.length === 0) return
    const kept = assignments.map((a) => ({
      gameId,
      baseId: a.baseId,
      challengeId: a.challengeId,
      teamId: a.teamId,
    }))
    setAutoAssignError(null)
    setAssignments.mutate([...kept, ...pairs], {
      onError: (err) =>
        setAutoAssignError(
          getApiErrorMessage(err, t('build.assignments.autoAssignFailed')),
        ),
    })
  }

  const newAction = currentTabMeta?.newLabelKey && (
    <Button
      onClick={handleNew}
      className="min-h-11"
      data-testid="new-entity-btn"
      disabled={drawerTab === 'bases' && baseRouteLocked}
      title={drawerTab === 'bases' && baseRouteLocked ? t('baseOrder.setupOnly') : undefined}
    >
      <Plus className="h-4 w-4" aria-hidden />
      {t(currentTabMeta.newLabelKey)}
    </Button>
  )

  return (
    <SlideDrawer open={drawerOpen && !settingsOpen} onClose={closeDrawer} width={PANEL_WIDTH} peekable>
      <div className="flex min-w-0 shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
        {isMobile ? (
          <SectionChooser active={drawerTab} onSelect={setDrawerTab} />
        ) : (
          <div
            className="flex min-w-0 flex-1 overflow-x-auto scrollbar-none"
            ref={tabStrip}
            role="group"
            aria-label={t('workspace.sections')}
            data-testid="drawer-tabs"
          >
            {CONTENT_SECTIONS.map(({ key, labelKey, Icon }) => (
              <button
                key={key}
                type="button"
                aria-pressed={drawerTab === key}
                onClick={() => setDrawerTab(key)}
                data-testid={`tab-${key}`}
                className={cn(
                  'flex min-h-12 flex-auto shrink-0 cursor-pointer flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium transition-colors',
                  drawerTab === key ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden />
                {t(labelKey)}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={closeDrawer}
          data-testid="drawer-close"
          aria-label={t('common.close')}
          className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {/* Body */}
      <div className="min-w-0 flex-1 flex min-h-0">
        <TabContent
          tab={drawerTab}
          gameId={gameId}
          newAction={newAction}
          autoLinkAction={
            <Button
              type="button"
              variant="outline"
              className="min-h-11 flex-1"
              onClick={handleAutoAssign}
              disabled={writingAssignments || game?.status === 'ended'}
              data-testid="auto-assign-btn"
              title={t('build.drawer.autoAssign')}
            >
              <Shuffle className="h-4 w-4" aria-hidden />
              {t('build.drawer.autoAssignShort')}
            </Button>
          }
          autoLinkFeedback={
            autoAssignError && (
              <p
                className="px-3 py-2 text-xs text-destructive"
                role="alert"
                data-testid="auto-assign-error"
              >
                {autoAssignError}
              </p>
            )
          }
        />
      </div>
      {footer && <div className="shrink-0 border-t border-border">{footer}</div>}
    </SlideDrawer>
  )
}

function TabContent({
  tab,
  gameId,
  newAction,
  autoLinkAction,
  autoLinkFeedback,
}: {
  tab: DrawerTab
  gameId: string
  newAction: ReactNode
  autoLinkAction: ReactNode
  autoLinkFeedback: ReactNode
}) {
  switch (tab) {
    case 'bases':
      return (
        <BasesTab
          gameId={gameId}
          newAction={newAction}
          autoLinkAction={autoLinkAction}
          autoLinkFeedback={autoLinkFeedback}
        />
      )
    case 'challenges':
      return <ChallengesTab gameId={gameId} newAction={newAction} />
    case 'teams':
      return <TeamsTab gameId={gameId} newAction={newAction} />
    case 'stages':
      return <StagesTab gameId={gameId} newAction={newAction} />
    case 'nfc':
      return <NfcTagsManager gameId={gameId} />
    case 'documents':
      return <ResourceBrowser key={gameId} gameId={gameId} showShareToggle />
  }
}

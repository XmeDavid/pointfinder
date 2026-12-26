import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FloatingBar } from '@/components/layout/FloatingBar'
import { Badge } from '@/components/ui/badge'
import { isPracticeGame, practiceHoursLeft } from '@/features/tutorials/practiceGame'
import { GameStatusBadge } from '@/components/status'
import { useElapsedTimer } from '@/hooks/ui/useElapsedTimer'
import { useWorkspaceStore } from '@/stores/workspace'
import { NAV_MODES, navModeOf } from '@/components/layout/workspaceModes'
import { useCreateStage } from '@/hooks/mutations/useStageMutations'
import { cn } from '@/lib/utils'
import type { Game, Stage } from '@/types/v2'
import { OpenStageButton } from '@/features/build/OpenStageButton'
import { StageStrip } from './StageStrip'

export interface TopBarProps {
  game: Game
  stages: Stage[]
}

export function TopBar({ game, stages }: TopBarProps) {
  const { t } = useTranslation()
  const practiceLabel = game.status === 'ended' ? t('tutorials.practice.ended') : t('tutorials.practice.endsIn', { hours: practiceHoursLeft(game.tutorialExpiresAt) })
  const elapsed = useElapsedTimer(game.status === 'live' ? game.startDate : null)
  const selectedStageId = useWorkspaceStore((s) => s.selectedStageId)
  const selectStage = useWorkspaceStore((s) => s.selectStage)
  const mode = useWorkspaceStore((s) => s.mode)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const createStage = useCreateStage(game.id)

  const hasStages = stages.length >= 2
  // Picking a closed stage while the event runs offers the one thing left to do with it.
  const closedStage = game.status === 'live' ? stages.find((s) => s.id === selectedStageId && !s.isActive) : undefined

  const handleCreateStage = () => {
    createStage.mutate({
      name: t('build.stage.defaultName', { number: stages.length + 1 }),
      transitionType: 'manual',
    })
  }

  return (
    <FloatingBar>
      <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-1 items-center gap-2 xl:flex-initial" data-testid="top-bar-primary">
          <Link to="/dashboard?view=organize" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-muted" aria-label={t('experience.backToOrganize')} data-testid="operator-back-btn"><ArrowLeft size={20} aria-hidden /></Link>
          <h1 className="min-w-0 truncate text-lg font-bold leading-tight text-foreground md:text-xl xl:max-w-80" title={game.name}>{game.name}</h1>
          <GameStatusBadge status={game.status} elapsed={elapsed} labelCase="upper" />
          {isPracticeGame(game) && (
            <Badge variant="info" className="shrink-0" data-testid="practice-game-badge" title={practiceLabel} aria-label={practiceLabel}>
              {t('tutorials.practice.badge')}
              <span className="hidden sm:inline" aria-hidden="true">
                {' · '}
                {game.status === 'ended' ? t('tutorials.practice.endedShort') : t('tutorials.practice.hoursShort', { hours: practiceHoursLeft(game.tutorialExpiresAt) })}
              </span>
            </Badge>
          )}
        </div>

        {/* A phone switches modes in the bar at the bottom of the screen. */}
        <div className="hidden shrink-0 items-center gap-1 rounded-lg bg-muted p-1 md:flex xl:order-last" role="group" aria-label={t('workspace.modes.label')}>
          {NAV_MODES.map(({ mode: m, labelKey, Icon }) => {
            const isActive = navModeOf(mode) === m
            return (
              <button
                key={m}
                type="button"
                aria-pressed={isActive}
                onClick={() => setMode(m)}
                className={cn(
                  'inline-flex min-h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors',
                  isActive ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon size={16} aria-hidden className={isActive ? 'text-primary' : undefined} />
                {t(labelKey)}
              </button>
            )
          })}
        </div>

        {/* Stages get a row of their own until everything fits beside the name. */}
        {(hasStages || closedStage) && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 max-xl:basis-full max-xl:border-t max-xl:border-border max-xl:pt-1 xl:flex-1 xl:border-l xl:border-border xl:pl-3">
            <StageStrip
              stages={stages}
              selectedStageId={selectedStageId}
              onSelectStage={selectStage}
              gameStatus={game.status}
              onCreateStage={handleCreateStage}
              className="max-md:w-full"
            />
            {closedStage && <OpenStageButton gameId={game.id} stage={closedStage} className="min-h-11 shrink-0 max-md:w-full" />}
          </div>
        )}
        {!hasStages && <div className="hidden flex-1 xl:block" />}
      </div>
    </FloatingBar>
  )
}

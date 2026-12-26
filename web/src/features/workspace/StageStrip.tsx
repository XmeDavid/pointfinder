import { Clock3, Flag, Lock, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Stage, GameStatus } from '@/types/v2'
import { dataColors } from '@/generated/colorValues'
import { cn } from '@/lib/utils'

const STAGE_COLOR_PALETTE = [
  dataColors.blue,
  dataColors.green,
  dataColors.purple,
  dataColors.pink,
  dataColors.cyan,
  dataColors.amber,
]

function getStageColor(orderIndex: number): string {
  return STAGE_COLOR_PALETTE[orderIndex % STAGE_COLOR_PALETTE.length]
}

function TransitionArrow({ type }: { type: Stage['transitionType'] }) {
  const { t } = useTranslation()
  return (
    <span className="flex items-center gap-0.5 text-muted-foreground text-xs shrink-0 select-none">
      {type === 'scheduled' && <span title={t('build.stageEditor.transitionType.scheduled')}><Clock3 size={13} aria-hidden /></span>}
      {type === 'trigger' && <span title={t('build.stageEditor.transitionType.trigger')}><Flag size={13} aria-hidden /></span>}
      <span>&rarr;</span>
    </span>
  )
}

const chip = (selected: boolean) => cn(
  'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm transition-colors md:min-h-9',
  selected ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground hover:bg-muted',
)

export interface StageStripProps {
  stages: Stage[]
  selectedStageId: string | null
  onSelectStage: (id: string | null) => void
  gameStatus: GameStatus
  onCreateStage?: () => void
  className?: string
}

export function StageStrip({ stages, selectedStageId, onSelectStage, gameStatus, onCreateStage, className }: StageStripProps) {
  const { t } = useTranslation()
  if (stages.length < 2) return null

  const sorted = [...stages].sort((a, b) => a.orderIndex - b.orderIndex)
  const isLive = gameStatus === 'live'

  return (
    <div
      className={cn('flex min-w-0 items-center gap-1.5', className)}
      data-testid="stage-strip"
    >
      {/* Only the stage chips scroll; the create button stays in view, inside the safe area. */}
      <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto scrollbar-none">
        <button type="button" aria-pressed={selectedStageId === null} onClick={() => onSelectStage(null)} className={chip(selectedStageId === null)}>
          {t('common.all')}
        </button>
        {sorted.map((stage, i) => (
          <div key={stage.id} className="flex shrink-0 items-center gap-1.5">
            {i > 0 && <TransitionArrow type={stage.transitionType} />}
            <button type="button" aria-pressed={selectedStageId === stage.id} onClick={() => onSelectStage(stage.id)} className={chip(selectedStageId === stage.id)}>
              {isLive && !stage.isActive && <Lock className="h-3.5 w-3.5 shrink-0" role="img" aria-label={t('status.stage.closed')} />}
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: getStageColor(stage.orderIndex) }} aria-hidden />
              <span className="max-w-48 truncate">{stage.name}</span>
            </button>
          </div>
        ))}
      </div>

      {gameStatus !== 'ended' && <button
        type="button"
        onClick={onCreateStage}
        className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:min-h-9"
      >
        <Plus size={16} aria-hidden />
        <span className="max-md:sr-only">{t('build.drawer.newStage')}</span>
      </button>}
    </div>
  )
}

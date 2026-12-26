import { useTranslation } from 'react-i18next'
import { BasePin } from '@/components/map/BasePin'
import { Button } from '@/components/ui/button'
import type { Scenario, TutorialProgress } from './types'

const STATUS_LABEL = {
  notStarted: 'tutorials.library.status.notStarted',
  in_progress: 'tutorials.library.status.inProgress',
  completed: 'tutorials.library.status.completed',
  skipped: 'tutorials.library.status.skipped',
} as const

const PIN = { notStarted: 'not_visited', in_progress: 'checked_in', completed: 'completed', skipped: 'not_visited' } as const

/** One tutorial as a stop on the list: its pin says how far it got, the words say it too. */
export function ScenarioCard({
  scenario,
  progress,
  onStart,
  onResume,
  onRestart,
}: {
  scenario: Scenario
  progress?: TutorialProgress
  onStart: () => void
  onResume: () => void
  onRestart: () => void
}) {
  const { t } = useTranslation()
  const key = progress?.status ?? 'notStarted'

  return (
    <li data-testid={`tutorial-card-${scenario.id}`} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-4 gap-y-3 p-4 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:items-center sm:p-5">
      <BasePin state={PIN[key]} className="self-start pt-0.5" />
      <div className="min-w-0">
        <h2 className="font-display text-lg font-bold leading-tight">{t(scenario.title)}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t(scenario.blurb)}</p>
        <p className="mt-1.5 text-sm text-muted-foreground">
          <span className="font-medium text-foreground" data-testid={`tutorial-status-${scenario.id}`}>{t(STATUS_LABEL[key])}</span>
          {', '}
          {t('tutorials.library.stepCount', { count: scenario.steps.length })}
        </p>
      </div>
      <div className="col-start-2 flex flex-wrap gap-2 sm:col-start-3">
        {progress?.status === 'in_progress' && (
          <Button type="button" className="h-11" onClick={onResume} data-testid={`tutorial-resume-${scenario.id}`}>
            {t('tutorials.library.resume')}
          </Button>
        )}
        {progress ? (
          <Button type="button" variant="outline" className="h-11" onClick={onRestart} data-testid={`tutorial-restart-${scenario.id}`}>
            {t('tutorials.library.restart')}
          </Button>
        ) : (
          <Button type="button" variant={scenario.entry === 'new-game' ? 'default' : 'outline'} className="h-11" onClick={onStart} data-testid={`tutorial-start-${scenario.id}`}>
            {t('tutorials.library.start')}
          </Button>
        )}
      </div>
    </li>
  )
}

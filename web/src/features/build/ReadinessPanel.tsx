import { useState } from 'react'
import { AlertCircle, ChevronDown, ChevronRight, Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Trail, type TrailStop } from '@/components/progress/Trail'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ReadinessStep, ReadinessStepId } from './readinessSteps'
import type { ReadinessCheck, ReadinessStatus } from './useReadinessChecks'

export interface ReadinessPanelProps {
  status: ReadinessStatus
  /** The steps with what each still needs. */
  steps: ReadinessStep[]
  /** Every finding that blocks going live; empty means ready once `status` is `ready`. */
  blockers: ReadinessCheck[]
  /** A non-blocking note: some base uses a method the legacy apps cannot play. */
  legacyNote: boolean
  /** A non-blocking note: a linked challenge is a choice question the legacy apps cannot answer. */
  legacyChoiceNote?: boolean
  expanded: boolean
  onToggle: (expanded: boolean) => void
  onOpenStep: (step: ReadinessStepId) => void
  onOpenCheck: (check: ReadinessCheck) => void
  onRetry: () => void
  onGoLive: () => void
  launching: boolean
  /** What stopped the last launch, as the organizer should read it. */
  launchError?: string | null
  /** One line at the foot of the content panel, while an editor is open. */
  compact?: boolean
}

/** Rows shown per step before the rest is folded away. */
const SHOWN = 3

/**
 * What is missing before the game can go live: a trail of the few things an organizer prepares,
 * each finding opening the editor that fixes it, ending in Go live. Loading, failed and outdated
 * checks are their own states: none of them ever looks ready.
 */
export function ReadinessPanel({
  status, steps, blockers, legacyNote, legacyChoiceNote = false, expanded, onToggle, onOpenStep,
  onOpenCheck, onRetry, onGoLive, launching, launchError, compact = false,
}: ReadinessPanelProps) {
  const { t } = useTranslation()
  const [unfolded, setUnfolded] = useState<ReadinessStepId | null>(null)
  const ready = status === 'ready' && blockers.length === 0
  const done = steps.filter((step) => step.state === 'done').length
  const progress = t('readiness.progress', { done, total: steps.length })
  const stateLabels = {
    done: t('readiness.state.done'), current: t('readiness.state.current'),
    todo: t('readiness.state.todo'), locked: t('readiness.state.locked'),
  }
  const hint = ({ id, checks, missing, count }: ReadinessStep) => {
    if (checks.length && missing !== 'nothing') return t('readiness.toFix', { count: checks.length })
    if (missing === 'firstBase') return t('readiness.steps.afterFirstBase')
    if (id === 'rules') return t('readiness.steps.rules.done')
    return count ? t(`readiness.steps.${id}.done`, { count }) : t(`readiness.steps.${id}.empty`)
  }

  const summary: TrailStop[] = [
    ...steps.map((step): TrailStop => ({ id: step.id, state: ready ? 'done' : step.state, label: <span className="sr-only">{t(`readiness.steps.${step.id}.title`)}</span> })),
    { id: 'live', state: ready ? 'current' : 'locked', label: <span className="sr-only">{t('readiness.steps.live.title')}</span> },
  ]
  const path: TrailStop[] = [
    ...steps.map((step): TrailStop => {
      const all = unfolded === step.id
      const shown = all ? step.checks : step.checks.slice(0, SHOWN)
      return {
        id: step.id,
        state: step.state,
        label: (
          <button type="button" onClick={() => onOpenStep(step.id)} data-testid={`readiness-step-${step.id}`}
            className="-my-2 inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-md text-left font-display text-base font-semibold text-foreground hover:underline">
            {t(`readiness.steps.${step.id}.title`)}
          </button>
        ),
        hint: hint(step),
        children: step.checks.length > 0 && (
          <ul className="-ml-2 mt-1">
            {shown.map((check) => (
              <li key={check.issue ? JSON.stringify(check.issue) : check.label}>
                <button type="button" onClick={() => onOpenCheck(check)} data-testid="check-fail"
                  className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm leading-snug text-foreground hover:bg-muted">
                  <span className="min-w-0 flex-1">{check.label}</span>
                  <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
            {!all && step.checks.length > SHOWN && (
              <li>
                <button type="button" onClick={() => setUnfolded(step.id)} className="min-h-11 cursor-pointer px-2 text-sm font-medium text-primary hover:underline">
                  {t('readiness.more', { count: step.checks.length - SHOWN })}
                </button>
              </li>
            )}
          </ul>
        ),
      }
    }),
    {
      id: 'live',
      state: 'locked',
      label: <span className="font-display text-base font-semibold">{t('readiness.steps.live.title')}</span>,
      hint: t('readiness.steps.live.locked'),
    },
  ]

  const notes = [legacyNote && ['readiness-legacy-note', 'readiness.legacyAppsNote'], legacyChoiceNote && ['readiness-legacy-choice-note', 'readiness.legacyChoiceNote']]
    .filter((note): note is string[] => !!note)
    .map(([id, key]) => (
      <p key={id} className="flex items-start gap-2 text-xs text-muted-foreground" data-testid={id}>
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        {t(key)}
      </p>
    ))
  const failure = launchError && (
    <p role="alert" className="text-sm text-destructive" data-testid="readiness-launch-error">{launchError}</p>
  )

  return (
    <div className="w-full min-w-0" data-testid="readiness-indicator">
      {status === 'loading' && (
        <p className={cn('text-sm text-muted-foreground', compact ? 'px-4 py-3' : 'p-4')} role="status" data-testid="readiness-loading">
          {t('readiness.checking')}
        </p>
      )}

      {(status === 'error' || status === 'stale') && (
        <div className={cn('flex items-center gap-3', compact ? 'px-4 py-2' : 'p-4')} role={status === 'error' ? 'alert' : 'status'} data-testid={`readiness-${status}`}>
          {status === 'error'
            ? <AlertCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
            : <Info className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
          <span className="min-w-0 flex-1 text-sm leading-snug">{t(status === 'error' ? 'readiness.unavailable' : 'readiness.stale')}</span>
          <Button variant="outline" className="min-h-11 shrink-0" onClick={onRetry} data-testid="readiness-retry">{t('readiness.retry')}</Button>
        </div>
      )}

      {ready && (
        <div className={cn(compact ? 'flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2' : 'space-y-3 p-4')} data-testid="readiness-ready">
          <h2 className={cn('font-bold text-foreground', compact ? 'flex-1 text-base' : 'text-xl')}>{t('readiness.ready')}</h2>
          {!compact && <Trail orientation="horizontal" label={t('readiness.title')} stateLabels={stateLabels} stops={summary} />}
          {!compact && notes}
          {failure}
          <Button className={cn('min-h-11', !compact && 'w-full text-base')} data-testid="go-live-btn" loading={launching} disabled={launching} onClick={onGoLive}>
            {t(launching ? 'build.compose.launching' : 'build.compose.goLive')}
          </Button>
        </div>
      )}

      {status === 'ready' && !ready && compact && (
        <button type="button" onClick={() => onToggle(true)} data-testid="readiness-toggle"
          className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-4 text-left text-sm hover:bg-muted">
          <span className="font-semibold text-foreground" data-testid="readiness-count">{progress}</span>
          <span className="ml-auto text-muted-foreground">{t('readiness.seeAll')}</span>
          <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
        </button>
      )}

      {status === 'ready' && !ready && !compact && (
        <>
          <button type="button" aria-expanded={expanded} onClick={() => onToggle(!expanded)} data-testid="readiness-toggle"
            className="flex w-full cursor-pointer items-start gap-3 px-4 pt-4 text-left">
            <span className="min-w-0 flex-1">
              <span className="block font-display text-xl font-bold leading-tight text-foreground">{t('readiness.title')}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground" data-testid="readiness-count">{progress}</span>
            </span>
            <ChevronDown size={20} aria-hidden className={cn('mt-0.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', expanded && 'rotate-180')} />
          </button>
          <div className="px-4 pb-4 pt-3">
            {expanded ? (
              <div className="space-y-3" data-testid="readiness-checklist">
                <Trail label={t('readiness.title')} stateLabels={stateLabels} stops={path} />
                {notes}
              </div>
            ) : (
              <>
                <Trail orientation="horizontal" label={t('readiness.title')} stateLabels={stateLabels} stops={summary} />
                <p className="mt-2 line-clamp-2 text-sm text-foreground">{t('readiness.next', { label: blockers[0].label })}</p>
              </>
            )}
            {failure}
          </div>
        </>
      )}
    </div>
  )
}

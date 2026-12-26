import { useTranslation } from 'react-i18next'
import { LockOpen } from 'lucide-react'
import { Scene, cn } from '@/components'
import type { SceneName } from '@/components/illustration/scenes'
import { RichContent } from '@/features/player/components/RichContent'

export type SubmissionOutcome = 'correct' | 'approved' | 'pending' | 'rejected' | 'sending' | 'queued'

export interface SubmissionResultProps {
  outcome: SubmissionOutcome
  feedback?: string | null
  /** Shown only for correct/approved outcomes. */
  completionContent?: string | null
  unlockedCount?: number
  /** A choice question: a wrong answer closes it instead of inviting another try. */
  finalAttempt?: boolean
  /** Checking in was the whole task, so nothing was answered or reviewed. */
  checkInOnly?: boolean
}

const LOOK: Record<SubmissionOutcome, { scene: SceneName; title: string; message: string }> = {
  correct: { scene: 'approved', title: 'result.correct', message: 'result.correctMsg' },
  approved: { scene: 'approved', title: 'result.approved', message: 'result.approvedMsg' },
  pending: { scene: 'sent', title: 'result.submitted', message: 'result.submittedMsg' },
  rejected: { scene: 'try-again', title: 'result.rejected', message: 'result.rejectedMsg' },
  sending: { scene: 'sent', title: 'result.sending', message: 'result.sendingMsg' },
  queued: { scene: 'offline', title: 'result.queued', message: 'result.queuedMsg' },
}

/** Did it count? What happened to the answer, the organizer's own words first, then whatever it unlocked. */
export function SubmissionResult({ outcome, feedback, completionContent, unlockedCount = 0, finalAttempt = false, checkInOnly = false }: SubmissionResultProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const accepted = outcome === 'correct' || outcome === 'approved'
  const look = finalAttempt && outcome === 'rejected' ? { scene: 'try-again' as const, title: 'result.incorrect', message: 'result.incorrectFinalMsg' }
    : accepted && checkInOnly ? { scene: 'approved' as const, title: 'result.visited', message: 'result.visitedMsg' }
      : LOOK[outcome]
  // An answer that can be changed keeps its picture small: the task and the answer field follow right below.
  const again = outcome === 'rejected' && !finalAttempt
  return (
    <section className={cn('flex flex-col gap-4', !again && 'max-md:my-auto')} role="status" aria-live="polite" data-testid="player-submission-result">
      {feedback && (
        <figure className="rounded-xl border-2 border-foreground/20 bg-card p-4">
          <figcaption className="text-sm font-medium text-muted-foreground">{t('result.feedback')}</figcaption>
          <blockquote className="mt-1 whitespace-pre-wrap text-lg font-medium leading-snug [overflow-wrap:anywhere]">{feedback}</blockquote>
        </figure>
      )}
      <div className={cn('flex items-center', again ? 'gap-4' : 'flex-col gap-2 text-center')}>
        <Scene name={look.scene} size={again ? 128 : 200} eager className={again ? '-my-1 h-28 w-28 shrink-0' : 'max-h-[28vh] w-auto'} />
        <div className="min-w-0">
          <p className={cn('text-balance font-display font-bold leading-tight', again ? 'text-2xl' : 'text-3xl')} data-testid="player-submission-status">{t(look.title)}</p>
          <p className={cn('mt-1 text-balance text-muted-foreground', again ? 'text-base' : 'mx-auto max-w-sm text-lg')}>{t(look.message)}</p>
        </div>
      </div>
      {unlockedCount > 0 && <p className="flex items-center justify-center gap-2 text-base font-semibold text-success"><LockOpen className="h-5 w-5 shrink-0" aria-hidden />{t('base.unlocked', { count: unlockedCount })}</p>}
      {accepted && !!completionContent?.trim() && (
        <div className="overflow-hidden rounded-xl border-2 border-success bg-card">
          <h2 className="flex items-center gap-2 bg-success px-4 py-2.5 text-lg font-bold text-success-foreground"><LockOpen className="h-5 w-5 shrink-0" aria-hidden />{t('result.unlockedInformation')}</h2>
          <RichContent html={completionContent} className="prose max-w-none p-4 text-foreground dark:prose-invert" />
        </div>
      )}
    </section>
  )
}

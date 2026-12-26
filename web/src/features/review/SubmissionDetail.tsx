import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Check, Maximize2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useTeams } from '@/hooks/queries/useTeams'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useBases } from '@/hooks/queries/useBases'
import { useGameVariables, useChallengeVariables } from '@/hooks/queries/useVariables'
import { useReviewSubmission } from '@/hooks/mutations/useSubmissionMutations'
import { useNow } from '@/hooks/ui/useNow'
import { useWorkspaceStore } from '@/stores/workspace'
import { relativeTime } from '@/features/player/relativeTime'
import { getApiErrorMessage } from '@/lib/api/errors'
import { cn } from '@/lib/utils'
import { resolveTemplate, type VariableMap } from '@/lib/variables/resolveTemplate'
import { scanReferences } from '@/lib/variables/scanReferences'
import { EmptyState } from '@/components/feedback/EmptyState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { StatusBadge } from '@/components/status'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { isChoiceAnswerType, type Challenge, type Submission, type Team } from '@/types'
import { AuthMedia } from './AuthMedia'
import { ChoiceReview } from './ChoiceReview'
import { MediaLightbox } from './MediaLightbox'
import { filesOf, isVideoUrl } from './media'
import { isTyping, waitingAnswers } from './queue'

interface SubmissionDetailProps {
  submissionId: string
  gameId: string
}

/** One answer: what the team sent, what was asked, and the decision. */
export default function SubmissionDetail({ submissionId, gameId }: SubmissionDetailProps) {
  const { t } = useTranslation()
  const reduceMotion = useReducedMotion()
  const { data: submissions, isLoading } = useSubmissions(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: teams = [] } = useTeams(gameId)
  const submission = submissions?.find((s) => s.id === submissionId)

  if (isLoading) return <LoadingState label={t('common.loading')} />
  if (!submission) return <EmptyState title={t('review.gone')} />
  const challenge = challenges.find((c) => c.id === submission.challengeId)
  const team = teams.find((item) => item.id === submission.teamId)

  // The grid turns stage and context into two columns that scroll on their own; below that they scroll as one.
  return (
    <motion.div
      key={submission.id}
      initial={reduceMotion ? false : { opacity: 0, x: 32 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[minmax(0,auto)_1fr] xl:grid-cols-[minmax(0,1fr)_23rem]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto lg:contents">
        <div className="flex flex-col bg-muted/50 lg:row-span-2 lg:overflow-y-auto">
          <Sender submission={submission} team={team} gameId={gameId} />
          <Evidence submission={submission} challenge={challenge} />
        </div>
        <div className="space-y-4 p-4 lg:overflow-y-auto lg:border-l lg:border-border">
          <Question submission={submission} challenge={challenge} team={team} gameId={gameId} />
        </div>
      </div>
      <Decision submission={submission} challenge={challenge} gameId={gameId} />
    </motion.div>
  )
}

function Sender({ submission, team, gameId }: { submission: Submission; team?: Team; gameId: string }) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const { data: bases = [] } = useBases(gameId)
  const base = bases.find((b) => b.id === submission.baseId)
  return (
    <header className="flex items-start gap-2.5 px-4 pt-3 md:px-6 md:pt-4">
      <span className="mt-2 h-3.5 w-3.5 shrink-0 rounded-full bg-muted-foreground" style={{ backgroundColor: team?.color }} />
      <div className="min-w-0">
        <h2 className="font-display text-xl font-bold [overflow-wrap:anywhere]">{team?.name ?? t('review.unknownTeam')}</h2>
        <p className="text-sm text-muted-foreground">
          {[base?.name, relativeTime(submission.submittedAt, now, i18n.language, t('command.feed.justNow'))].filter(Boolean).join(' · ')}
        </p>
      </div>
    </header>
  )
}

function Evidence({ submission, challenge }: { submission: Submission; challenge?: Challenge }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<string | null>(null)
  const files = filesOf(submission)
  const photos = files.filter((url) => !isVideoUrl(url))
  const choices = challenge && isChoiceAnswerType(challenge.answerType) && challenge.choiceOptions?.length ? challenge.choiceOptions : null

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 p-4 md:p-6">
      {files.map((url, index) => {
        const alt = t('submissions.altFile', { index: index + 1 })
        return (
          <figure key={url} className="flex w-full max-w-3xl flex-col items-center gap-1.5">
            {isVideoUrl(url) ? <AuthMedia url={url} alt={alt} className="max-h-[60dvh] rounded-md" /> : (
              <button
                type="button"
                title={t('submissions.viewFullscreen')}
                onClick={() => setOpen(url)}
                className="group relative w-full max-w-xl cursor-zoom-in rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <AuthMedia url={url} alt={alt} preview className="mx-auto max-h-[45dvh] w-full rounded-md lg:max-h-[62dvh]" />
                <span aria-hidden className="absolute bottom-2 right-2 grid h-9 w-9 place-items-center rounded-md border border-border bg-card text-foreground shadow-panel">
                  <Maximize2 size={16} />
                </span>
              </button>
            )}
            {files.length > 1 && <figcaption className="text-xs tabular-nums text-muted-foreground">{index + 1} / {files.length}</figcaption>}
          </figure>
        )
      })}
      {choices ? (
        <div className="w-full max-w-xl">
          <ChoiceReview options={choices} selectedOptionIds={submission.selectedOptionIds ?? []} answer={submission.answer} />
        </div>
      ) : submission.answer && (
        <p className={files.length
          ? 'w-full max-w-xl whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere]'
          : 'w-full max-w-2xl whitespace-pre-wrap rounded-lg border border-border bg-card p-5 text-xl leading-relaxed [overflow-wrap:anywhere] md:p-8 md:text-2xl md:leading-relaxed'}>
          {submission.answer}
        </p>
      )}
      {open && <MediaLightbox urls={photos} initialIndex={photos.indexOf(open)} onClose={() => setOpen(null)} />}
    </div>
  )
}

/** What was asked and what a right answer looks like, with the team's own values filled in. */
function Question({ submission, challenge, team, gameId }: { submission: Submission; challenge?: Challenge; team?: Team; gameId: string }) {
  const { t } = useTranslation()
  const { data: gameVars } = useGameVariables(gameId)
  const { data: challengeVars } = useChallengeVariables(gameId, submission.challengeId)

  // Challenge-scoped values win over game-scoped ones.
  const teamVars = useMemo<VariableMap>(() => {
    const map = new Map<string, string>()
    for (const variable of [...(gameVars?.variables ?? []), ...(challengeVars?.variables ?? [])]) {
      const value = variable.teamValues?.[submission.teamId]
      if (value != null) map.set(variable.key, value)
    }
    return map
  }, [gameVars, challengeVars, submission.teamId])

  const expected = challenge?.correctAnswer ?? []
  const references = [...new Set(expected.flatMap((answer) => scanReferences(answer)))]
  const missing = references.filter((key) => !teamVars.has(key))

  return (
    <section data-testid="challenge-context" className="space-y-4 text-sm">
      <div>
        <h3 className="font-display text-lg font-bold leading-6 [overflow-wrap:anywhere]">{challenge?.title ?? t('review.unknownChallenge')}</h3>
        {challenge?.description && <p className="mt-1 text-muted-foreground [overflow-wrap:anywhere]">{challenge.description}</p>}
      </div>
      {expected.length > 0 && (
        <div data-testid="expected-answer-block" className="space-y-3">
          <Labelled label={t(references.length ? 'submissions.expectedRaw' : 'submissions.expectedAnswer')}>
            <p className="text-base font-medium [overflow-wrap:anywhere]">{expected.join(', ')}</p>
          </Labelled>
          {references.length > 0 && (
            <Labelled label={t('review.resolvedFor', { team: team?.name ?? t('review.unknownTeam') })}>
              <p data-testid="resolved-expected-answer" className="text-base font-medium [overflow-wrap:anywhere]">
                {expected.map((answer) => resolveTemplate(answer, teamVars)).join(', ')}
              </p>
              {missing.length > 0 && (
                <p data-testid="resolved-expected-answer-warning" className="text-destructive">
                  {missing.map((key) => t('review.missingVariable', { key })).join(' ')}
                </p>
              )}
            </Labelled>
          )}
        </div>
      )}
      {challenge?.operatorNotes && (
        <Labelled label={t('review.notes')}>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{challenge.operatorNotes}</p>
        </Labelled>
      )}
    </section>
  )
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-0.5 text-xs text-muted-foreground">{label}</p>{children}</div>
}

function Decision({ submission, challenge, gameId }: { submission: Submission; challenge?: Challenge; gameId: string }) {
  const { t } = useTranslation()
  const { data: submissions = [] } = useSubmissions(gameId)
  const selectSubmission = useWorkspaceStore((s) => s.selectSubmission)
  const review = useReviewSubmission(gameId)
  const [typedPoints, setPoints] = useState<number | null>(null)
  const [feedback, setFeedback] = useState(submission.feedback ?? '')
  const [overriding, setOverriding] = useState(false)

  const points = typedPoints ?? submission.points ?? challenge?.points ?? 0
  const isPending = submission.status === 'pending'
  const approved = submission.status === 'approved' || submission.status === 'correct'

  function decide(status: 'approved' | 'rejected') {
    if (review.isPending || review.isSuccess && !overriding) return
    review.mutate(
      { submissionId: submission.id, status, feedback: feedback || undefined, ...(status === 'approved' && { points }) },
      // Not called once the organizer has moved to another answer, so it never pulls them away from it.
      {
        onSuccess: () => {
          if (overriding) setOverriding(false)
          else selectSubmission(waitingAnswers(submissions).find((s) => s.id !== submission.id)?.id ?? null)
        },
      },
    )
  }

  useEffect(() => {
    if (!isPending) return
    function onKey(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return
      const status = { a: 'approved', r: 'rejected' }[e.key.toLowerCase()] as 'approved' | 'rejected' | undefined
      if (!status) return
      e.preventDefault()
      decide(status)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="shrink-0 space-y-3 border-t border-border bg-card p-3 md:px-4 lg:border-l">
      {!isPending && (
        <div data-testid="reviewed-state" className="space-y-2">
          <div className="flex items-center gap-2 text-sm">
            <StatusBadge tone={approved ? 'success' : 'destructive'} label={t(approved ? 'review.filters.approved' : 'review.filters.rejected')} />
            {approved && submission.points != null && <span className="tabular-nums text-muted-foreground">{submission.points} {t('common.pts')}</span>}
            {!overriding && (
              <Button type="button" variant="outline" className="ml-auto h-11 md:h-9" data-testid="override-btn" onClick={() => { review.reset(); setOverriding(true) }}>
                {t('submissions.override')}
              </Button>
            )}
          </div>
          {submission.feedback && !overriding && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{submission.feedback}</p>}
        </div>
      )}
      {(isPending || overriding) && (
        <>
          <div className="flex gap-3">
            <label className="w-20 shrink-0 text-xs text-muted-foreground">
              <span className="mb-1 block">{t('review.points')}</span>
              <Input type="number" inputMode="numeric" value={points} onChange={(e) => setPoints(Number(e.target.value))} data-testid="points-input" className="h-11 font-display text-lg font-bold tabular-nums text-foreground" />
            </label>
            <label className="min-w-0 flex-1 text-xs text-muted-foreground">
              <span className="mb-1 block">{t('submissions.feedbackLabel')}</span>
              <Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder={t('submissions.feedbackPlaceholder')} rows={1} data-testid="feedback-input" className="max-h-28 min-h-11 resize-none text-foreground [field-sizing:content]" />
            </label>
          </div>
          {review.isError && <p role="alert" className="text-sm text-destructive">{getApiErrorMessage(review.error, t('common.serverError'))}</p>}
          <div className="flex gap-3">
            <DecisionButton status="rejected" busy={review.isPending} sending={review.isPending && review.variables?.status === 'rejected'} onClick={() => decide('rejected')} />
            <DecisionButton status="approved" busy={review.isPending} sending={review.isPending && review.variables?.status === 'approved'} onClick={() => decide('approved')} />
          </div>
        </>
      )}
    </div>
  )
}

function DecisionButton({ status, busy, sending, onClick }: { status: 'approved' | 'rejected'; busy: boolean; sending: boolean; onClick: () => void }) {
  const { t } = useTranslation()
  const approve = status === 'approved'
  const Icon = approve ? Check : X
  return (
    <Button
      type="button"
      variant={approve ? 'default' : 'outline'}
      data-testid={approve ? 'approve-btn' : 'reject-btn'}
      disabled={busy}
      loading={sending}
      onClick={onClick}
      aria-keyshortcuts={approve ? 'a' : 'r'}
      className={cn('h-12 min-w-0 px-3 text-base lg:px-2', approve ? 'flex-[2_1_auto]' : 'flex-[1_1_auto] text-destructive')}
    >
      {!sending && <Icon size={18} aria-hidden />}
      <span className="truncate">{t(approve ? 'submissions.approve' : 'submissions.reject')}</span>
    </Button>
  )
}

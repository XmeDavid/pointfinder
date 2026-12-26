import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError, type QuizImage, type QuizPlayerView, type QuizRef } from '@pointfinder/api'
import { isPreparing, QuizFinalConflict, type PendingQuiz } from '@pointfinder/game-core'
import { useServices } from '@/app/player/services'
import { describeFailedAction } from '@/app/player/errors'
import { openQuizDraft, quizDraftKey, quizProjectionKey, readPlayerQuiz, type QuizScope, type QuizDraft } from '@/app/player/quizStorage'
import { Button, Skeleton } from '@/components'
import type { PlayerGame } from '../usePlayerGame'
import { RichContent } from './RichContent'
import { ChoiceRows } from './ChoiceAnswer'
import { NextBar } from './NextBar'
import { Notice } from './Notice'
import { QuizResult } from './QuizResult'
import { ActionBar } from './Screen'

type QuizProps = { scope: QuizScope; quiz: QuizRef; challengeId: string; live: boolean; needsPresence: boolean; confirmPresence: () => Promise<boolean>; game: PlayerGame }

function LoadingQuiz() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  return <Skeleton className="h-24 motion-reduce:animate-none" role="status" aria-label={t('common.loading')} aria-busy="true" />
}

export function BaseQuiz(props: QuizProps) {
  const { scope, quiz, challengeId, live, game } = props
  const { client, cache } = useServices()
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const [conflict, setConflict] = useState<{ projection: string; draft: string }>()
  const checkedInAt = game.snapshot?.progress.find(row => row.baseId === scope.baseId)?.checkedInAt
  const proof = game.pending.find(row => row.type === 'check_in' && row.baseId === scope.baseId && row.state !== 'failed')
  const visit = proof ? `proof:${proof.id}` : checkedInAt
  const query = useQuery({
    queryKey: ['playerQuiz', scope.gameId, scope.playerId, scope.teamId, scope.baseId, quiz.quizId, quiz.revisionId, visit],
    queryFn: async () => {
      let cacheState: 'offline' | 'write_failed' | undefined
      const view = await readPlayerQuiz(cache, scope, quiz, async () => {
        const current = client.session.current
        const response = await client.api.quizzes.player(scope.gameId, scope.baseId)
        const active = client.session.current
        if (active.kind !== 'player' || current.kind !== 'player' || active.token !== current.token || active.playerId !== scope.playerId || active.teamId !== scope.teamId) throw new ApiError({ status: 403, message: 'Session changed' })
        return response
      }, visit, state => { cacheState = state })
      return { view, cacheState }
    },
    staleTime: 0, retry: false, networkMode: 'always', refetchOnReconnect: 'always',
  })
  const { error } = query, view = query.data?.view
  const unauthorized = game.needsAuth || [401, 403].includes((error as ApiError | null)?.status ?? 0)
  if (unauthorized) return <Notice tone="destructive">{t('quiz.authorization')}</Notice>
  if (error || (view && view.challengeId !== challengeId)) {
    const message = error instanceof ApiError && error.status === 0 ? 'quiz.downloadNeeded' :
      error instanceof ApiError && error.code === 'QUIZ_REVISION_STALE' ? 'quiz.staleRevision' : 'quiz.unavailable'
    return <Notice tone="warning">{t(message)} <Button variant="link" onClick={() => { game.refetch(); void query.refetch() }}>{t('common.retry')}</Button></Notice>
  }
  if (!view) return <LoadingQuiz />

  const { team } = view
  const finals = game.pending.filter((row): row is PendingQuiz => row.type === 'submission' && row.submissionKind === 'base_quiz' && row.baseId === scope.baseId &&
    row.gameId === scope.gameId && row.playerId === scope.playerId && row.teamId === scope.teamId)
  const pending = finals.find(row => row.quizAttempt.runId === view.runId && row.quizAttempt.revisionId === view.revisionId && row.quizAttempt.expectedSlotVersion === team.slotVersion)
  const refusal = pending?.state === 'failed' && (pending.lastErrorStatus === 403 || pending.lastErrorStatus === 404) ?
    t(pending.lastErrorStatus === 403 ? 'quiz.authorization' : 'quiz.unavailable') : null
  if (refusal && query.data?.cacheState === 'offline') return <Notice tone="destructive">{refusal}</Notice>
  const stale = finals.filter(row => row !== pending && row.state === 'failed' && row.lastErrorStatus !== 403 && row.lastErrorStatus !== 404)
  const receipts = game.receipts.flatMap(row => row.type === 'base_quiz' && row.playerId === scope.playerId && row.teamId === scope.teamId && row.gameId === scope.gameId && row.baseId === scope.baseId &&
    row.quizReceipt.runId === view.runId && row.quizReceipt.revisionId === view.revisionId ? [row.quizReceipt] : [])
  const duplicate = receipts.some(row => row.duplicate)
  const latest = receipts.sort((left, right) => right.slotVersionUsed - left.slotVersionUsed)[0]
  const receipt = latest && (team.state !== 'available' || latest.slotVersionUsed === team.slotVersion) ? latest : null
  const blockedVisit = pending && game.pending.some(row => row.type === 'check_in' && row.baseId === scope.baseId && row.state === 'failed' && !isPreparing(row))
  const terminal = team.state !== 'available' || team.attemptsRemaining === 0
  const editable = !terminal && live && !pending && !receipt
  const draftKey = quizDraftKey(scope, { ...view, expectedSlotVersion: team.slotVersion })
  const projectionKey = quizProjectionKey(scope, view.revisionId, view.runId)

  return <section data-testid="player-base-quiz" aria-label={t('quiz.title')} className="flex min-w-0 flex-col gap-4">
      {query.data?.cacheState === 'write_failed' && <Notice tone="warning">{t('quiz.cacheFailed')}</Notice>}
      {conflict?.projection === projectionKey && <Notice tone="destructive">{t('quiz.localConflict')}</Notice>}
      {!editable && <div role="status" aria-live="polite" tabIndex={-1} ref={focusHeading} className="flex flex-col gap-2 rounded-md focus-visible:outline-ring focus-visible:outline-offset-4">
        {pending && conflict?.draft !== draftKey && <Notice role="presentation" tone="warning">{refusal ?? (blockedVisit ? t('quiz.visitFailed') : pending.state === 'failed' ? describeFailedAction(pending.lastErrorCode, pending.lastErrorDetails, pending.lastError, t) : t('quiz.queued'))}</Notice>}
        {pending?.state === 'failed' && !refusal && <details><summary className="min-h-11 cursor-pointer">{t('quiz.review')}</summary><AnswerReview view={view} answers={pending.quizAttempt.answers} /></details>}
        <QuizResult state={team.state} outcome={receipt?.outcome} duplicate={duplicate} pending={!!pending} closed={!live} />
      </div>}
      {editable && duplicate && <Notice tone="info" role="status">{t('quiz.duplicateKept')}</Notice>}
      {editable && conflict?.draft !== draftKey && <LoadDraft key={draftKey} {...props} view={view} draftKey={draftKey} onConflict={() => setConflict({ projection: projectionKey, draft: draftKey })} />}
      {stale.map(action => <HistoricalReview key={action.id} action={action} />)}
      {!editable && <NextBar game={game} baseId={scope.baseId} />}
  </section>
}

function focusHeading(node: HTMLElement | null) { node?.focus({ preventScroll: true }) }

function HistoricalReview({ action }: { action: PendingQuiz }) {
  const { cache } = useServices()
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { revisionId, runId, answers } = action.quizAttempt
  const key = quizProjectionKey(action, revisionId, runId)
  const { data, isPending } = useQuery({ queryKey: ['quizHistory', key], queryFn: () => cache.load<QuizPlayerView>(key), retry: false, networkMode: 'always' })
  const view = data?.snapshot
  return <details><summary className="min-h-11 cursor-pointer">{t('quiz.review')}</summary>
    <p>{describeFailedAction(action.lastErrorCode, action.lastErrorDetails, action.lastError, t)}</p>
    {isPending ? <LoadingQuiz /> : view && view.runId === runId && view.revisionId === revisionId && view.baseId === action.baseId && view.challengeId === action.challengeId ? <AnswerReview view={view} answers={answers} /> : <p>{t('quiz.oldContentUnavailable')}</p>}
  </details>
}

const promptClass = 'prose min-w-0 max-w-full [overflow-wrap:anywhere] text-foreground dark:prose-invert'

function AnswerReview({ view, answers }: { view: QuizPlayerView; answers: PendingQuiz['quizAttempt']['answers'] }) {
  return <ol className="min-w-0 list-decimal space-y-3 pl-5">{view.questions.map(question => {
    const ids = answers.find(answer => answer.questionId === question.id)?.selectedOptionIds
    return <li key={question.id}><RichContent html={question.promptHtml} className={promptClass} /><p className="text-muted-foreground [overflow-wrap:anywhere]">{question.options.filter(option => ids?.includes(option.id)).map(option => option.text).join(', ')}</p></li>
  })}</ol>
}

type EditorProps = QuizProps & { view: QuizPlayerView; draftKey: string; onConflict: () => void }
function LoadDraft(props: EditorProps) {
  const { cache } = useServices()
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['quizDraft', props.draftKey], queryFn: () => openQuizDraft(cache, props.draftKey), networkMode: 'always', gcTime: 0, retry: false, staleTime: 0, refetchOnMount: 'always' })
  if (isPending) return <LoadingQuiz />
  if (error) return <Notice tone="destructive">{t('quiz.storage')} <Button variant="link" onClick={() => void refetch()}>{t('common.retry')}</Button></Notice>
  return <QuizEditor {...props} initial={data} />
}

function QuestionImage({ image, scope }: { image: QuizImage; scope: QuizScope }) {
  const { client } = useServices()
  const [failed, setFailed] = useState(false)
  const files = useQuery({ queryKey: ['quizImages', scope.gameId, scope.teamId, scope.playerId], queryFn: () => client.api.player.files(scope.gameId), retry: false })
  const url = files.data?.find(file => file.id === image.resourceId && file.sharedWithPlayers)?.downloadUrl
  return !failed && url ? <img src={url} alt={image.alt} onError={() => setFailed(true)} className="max-h-60 max-w-full object-contain" /> : <p className="text-muted-foreground">{image.alt}</p>
}

function QuizEditor({ scope, view, draftKey, initial, needsPresence, confirmPresence, game, onConflict }: EditorProps & { initial: QuizDraft }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { cache, queue } = useServices()
  const [draft, setDraft] = useState(initial)
  const [saved, setSaved] = useState(Object.keys(initial.picks).length > 0)
  const [failure, setFailure] = useState<'storage' | 'authorization' | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const questions = view.questions, position = draft.position, question = questions[position]
  const answers = questions.map(({ id, options }) => ({ questionId: id, selectedOptionIds: options.filter(option => draft.picks[id]?.includes(option.id)).map(option => option.id) }))
  const answered = answers.filter(answer => answer.selectedOptionIds.length > 0).length
  async function persist(next: QuizDraft) {
    if (lock.current) return
    lock.current = true; setBusy(true); setSaved(false); setFailure(null); setDraft(next)
    try { await cache.save(draftKey, 0, next, 'update'); setSaved(true) }
    catch { setFailure('storage') }
    finally { lock.current = false; setBusy(false) }
  }
  async function finish() {
    if (lock.current || answered !== questions.length || question) return
    lock.current = true; setBusy(true); setFailure(null)
    try {
      if (!(await confirmPresence())) return
      await queue.enqueueQuiz({ ...scope, id: draft.id, challengeId: view.challengeId, quizAttempt: { runId: view.runId, revisionId: view.revisionId, expectedSlotVersion: view.team.slotVersion, answers } })
      if (navigator.onLine !== false) void game.sync().catch(() => {})
    } catch (error) {
      if (error instanceof QuizFinalConflict) onConflict()
      else setFailure((error as ApiError)?.status === 401 ? 'authorization' : 'storage')
    }
    finally { lock.current = false; setBusy(false) }
  }
  return <>
    <h3 key={position} ref={focusHeading} tabIndex={-1} className="font-display text-xl font-bold">{question ? t('quiz.questionOf', { number: position + 1, total: questions.length }) : t('quiz.review')}</h3>
    {question ? <>
      <RichContent html={question.promptHtml} className={promptClass} />
      {question.image && <QuestionImage key={question.image.resourceId} image={question.image} scope={scope} />}
      <ChoiceRows options={question.options} multiple={question.kind === 'multiple_choice'} selected={draft.picks[question.id] ?? []} busy={busy} onChange={ids => void persist({ ...draft, picks: { ...draft.picks, [question.id]: ids } })} />
    </> : <>
      <p>{t('quiz.answered', { answered, total: questions.length })}</p>
      <AnswerReview view={view} answers={answers} />
      {needsPresence && <p>{t('solve.presenceInstructions')}</p>}
    </>}
    {failure ? <Notice tone="destructive">{t(`quiz.${failure}`)}</Notice> : <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{saved && t('quiz.savedHere')}</p>}
    <ActionBar>
      {position > 0 && <Button variant="outline" className="bg-card" disabled={busy} onClick={() => void persist({ ...draft, position: position - 1 })}>{t('common.back')}</Button>}
      {question ? <Button disabled={busy || !draft.picks[question.id]?.length} onClick={() => void persist({ ...draft, position: position + 1 })}>{t(position === questions.length - 1 ? 'quiz.review' : 'quiz.next')}</Button>
        : <Button disabled={busy || !questions.length || answered !== questions.length} onClick={() => void finish()}>{t('quiz.submitTeam')}</Button>}
    </ActionBar>
  </>
}

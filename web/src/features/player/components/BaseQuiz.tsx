import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError, type QuizImage, type QuizPlayerView, type QuizRef } from '@pointfinder/api'
import type { PendingQuiz } from '@pointfinder/game-core'
import { useServices } from '@/app/player/services'
import { describeFailedAction } from '@/app/player/errors'
import { quizDraftKey, readPlayerQuiz, type QuizScope, type QuizDraft } from '@/app/player/quizStorage'
import { Alert, Button, Card, CardContent, CardHeader, CardTitle, Skeleton } from '@/components'
import type { PlayerGame } from '../usePlayerGame'
import { RichContent } from './RichContent'
import { ChoiceRows } from './ChoiceAnswer'
import { QuizResult } from './QuizResult'

type QuizProps = { scope: QuizScope; quiz: QuizRef; challengeId: string; title: string; live: boolean; needsPresence: boolean; confirmPresence: () => Promise<boolean>; game: PlayerGame }

function LoadingQuiz() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  return <Skeleton className="h-24 motion-reduce:animate-none" role="status" aria-label={t('common.loading')} aria-busy="true" />
}

export function BaseQuiz(props: QuizProps) {
  const { scope, quiz, challengeId, title, live, game } = props
  const { client, cache } = useServices()
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const checkedInAt = game.snapshot?.progress.find(row => row.baseId === scope.baseId)?.checkedInAt
  const query = useQuery({
    queryKey: ['playerQuiz', scope.gameId, scope.playerId, scope.teamId, scope.baseId, quiz.quizId, quiz.revisionId, checkedInAt],
    queryFn: () => readPlayerQuiz(cache, scope, quiz, async () => {
      const current = client.session.current
      const view = await client.api.quizzes.player(scope.gameId, scope.baseId)
      const active = client.session.current
      if (active.kind !== 'player' || current.kind !== 'player' || active.token !== current.token || active.playerId !== scope.playerId || active.teamId !== scope.teamId) throw new ApiError({ status: 403, message: 'Session changed' })
      return view
    }, checkedInAt),
    staleTime: 0, retry: false, networkMode: 'always', refetchOnReconnect: 'always',
  })
  const { data: view, error } = query
  const refusal = game.pending.find(row => row.type === 'submission' && row.submissionKind === 'base_quiz' && row.baseId === scope.baseId &&
    row.playerId === scope.playerId && row.teamId === scope.teamId && row.state === 'failed' && (row.lastErrorStatus === 403 || row.lastErrorStatus === 404))
  const unauthorized = game.needsAuth || refusal?.lastErrorStatus === 403 || [401, 403].includes((error as ApiError | null)?.status ?? 0)
  if (unauthorized) return <Alert>{t('quiz.authorization')}</Alert>
  if (refusal) return <Alert>{t('quiz.unavailable')}</Alert>
  if (error || (view && view.challengeId !== challengeId)) {
    const message = error instanceof ApiError && error.status === 0 ? 'quiz.downloadNeeded' :
      error instanceof ApiError && error.code === 'QUIZ_REVISION_STALE' ? 'quiz.staleRevision' : 'quiz.unavailable'
    return <Alert variant="warning">{t(message)} <Button variant="link" onClick={() => { game.refetch(); void query.refetch() }}>{t('common.retry')}</Button></Alert>
  }
  if (!view) return <LoadingQuiz />

  const { team } = view
  const pending = game.pending.find((row): row is PendingQuiz => row.type === 'submission' && row.submissionKind === 'base_quiz' && row.baseId === scope.baseId &&
    row.playerId === scope.playerId && row.teamId === scope.teamId && row.quizAttempt.runId === view.runId && row.quizAttempt.revisionId === view.revisionId &&
    (team.state !== 'available' || row.quizAttempt.expectedSlotVersion === team.slotVersion))
  const ack = [...game.receipts].reverse().find(row => row.type === 'base_quiz' && row.playerId === scope.playerId && row.teamId === scope.teamId && row.baseId === scope.baseId &&
    row.quizReceipt.runId === view.runId && row.quizReceipt.revisionId === view.revisionId)
  const latest = ack?.type === 'base_quiz' ? ack.quizReceipt : null
  const receipt = latest && (team.state !== 'available' || latest.slotVersionUsed === team.slotVersion) ? latest : null
  const blockedVisit = pending && game.pending.some(row => row.type === 'check_in' && row.baseId === scope.baseId && row.state === 'failed')
  const terminal = team.state !== 'available' || team.attemptsRemaining === 0
  const editable = !terminal && live && !pending && !receipt
  const draftKey = quizDraftKey(scope, { ...view, expectedSlotVersion: team.slotVersion })

  return <Card data-testid="player-base-quiz">
    <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
    <CardContent className="flex flex-col gap-4">
      {!editable && <div role="status" aria-live="polite" tabIndex={-1} ref={focusHeading} className="flex flex-col gap-2 rounded-md focus-visible:outline-ring focus-visible:outline-offset-4">
        {pending && <Alert role="presentation" variant="warning">{blockedVisit ? t('quiz.visitFailed') : pending.state === 'failed' ? describeFailedAction(pending.lastErrorCode, pending.lastErrorDetails, pending.lastError, t) : t('quiz.queued')}</Alert>}
        {pending?.state === 'failed' && <details><summary className="min-h-11 cursor-pointer">{t('quiz.review')}</summary><AnswerReview view={view} answers={pending.quizAttempt.answers} /></details>}
        <QuizResult state={team.state} outcome={receipt?.outcome} pending={!!pending} closed={!live} />
      </div>}
      {editable && latest?.duplicate && <Alert variant="info" role="status">{t('quiz.duplicateKept')}</Alert>}
      {editable && <LoadDraft key={draftKey} {...props} view={view} draftKey={draftKey} />}
    </CardContent>
  </Card>
}

function focusHeading(node: HTMLElement | null) { node?.focus({ preventScroll: true }) }

function AnswerReview({ view, answers }: { view: QuizPlayerView; answers: PendingQuiz['quizAttempt']['answers'] }) {
  return <ol className="list-decimal space-y-3 pl-5">{view.questions.map(question => {
    const ids = answers.find(answer => answer.questionId === question.id)?.selectedOptionIds
    return <li key={question.id}><RichContent html={question.promptHtml} /><p className="break-words text-muted-foreground">{question.options.filter(option => ids?.includes(option.id)).map(option => option.text).join(', ')}</p></li>
  })}</ol>
}

type EditorProps = QuizProps & { view: QuizPlayerView; draftKey: string }
function LoadDraft(props: EditorProps) {
  const { cache } = useServices()
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { data, isPending, error, refetch } = useQuery({ queryKey: ['quizDraft', props.draftKey], queryFn: () => cache.load<QuizDraft>(props.draftKey), networkMode: 'always', gcTime: 0, retry: false, staleTime: 0, refetchOnMount: 'always' })
  if (isPending) return <LoadingQuiz />
  if (error) return <Alert>{t('quiz.storage')} <Button variant="link" onClick={() => void refetch()}>{t('common.retry')}</Button></Alert>
  return <QuizEditor {...props} initial={data?.snapshot} />
}

function QuestionImage({ image, scope }: { image: QuizImage; scope: QuizScope }) {
  const { client } = useServices()
  const [failed, setFailed] = useState(false)
  const files = useQuery({ queryKey: ['quizImages', scope.gameId, scope.teamId, scope.playerId], queryFn: () => client.api.player.files(scope.gameId), retry: false })
  const url = files.data?.find(file => file.id === image.resourceId && file.sharedWithPlayers)?.downloadUrl
  return !failed && url ? <img src={url} alt={image.alt} onError={() => setFailed(true)} className="max-h-60 max-w-full object-contain" /> : <p className="text-muted-foreground">{image.alt}</p>
}

function QuizEditor({ scope, view, draftKey, initial, needsPresence, confirmPresence, game }: EditorProps & { initial?: QuizDraft }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { cache, queue } = useServices()
  const [draft, setDraft] = useState<QuizDraft>(() => initial ?? { id: crypto.randomUUID(), position: 0, picks: {} })
  const [saved, setSaved] = useState(Boolean(initial))
  const [failure, setFailure] = useState<'storage' | 'authorization' | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const questions = view.questions, position = draft.position, question = questions[position]
  const answers = questions.map(({ id, options }) => ({ questionId: id, selectedOptionIds: options.filter(option => draft.picks[id]?.includes(option.id)).map(option => option.id) }))
  const answered = answers.filter(answer => answer.selectedOptionIds.length > 0).length
  async function persist(next: QuizDraft) {
    if (lock.current) return
    lock.current = true; setBusy(true); setSaved(false); setFailure(null); setDraft(next)
    try { await cache.save(draftKey, 0, next); setSaved(true) }
    catch { setFailure('storage') }
    finally { lock.current = false; setBusy(false) }
  }
  async function finish() {
    if (lock.current || answered !== questions.length || question) return
    lock.current = true; setBusy(true); setFailure(null)
    try {
      await cache.save(draftKey, 0, draft)
      if (!(await confirmPresence())) return
      await queue.enqueueQuiz({ ...scope, id: draft.id, challengeId: view.challengeId, quizAttempt: { runId: view.runId, revisionId: view.revisionId, expectedSlotVersion: view.team.slotVersion, answers } })
      if (navigator.onLine !== false) void game.sync().catch(() => {})
    } catch (error) { setFailure((error as ApiError)?.status === 401 ? 'authorization' : 'storage') }
    finally { lock.current = false; setBusy(false) }
  }
  return <>
    <h3 key={position} ref={focusHeading} tabIndex={-1} className="font-semibold">{question ? t('quiz.questionOf', { number: position + 1, total: questions.length }) : t('quiz.review')}</h3>
    {question ? <>
      <RichContent html={question.promptHtml} className="prose prose-sm max-w-none break-words text-foreground dark:prose-invert" />
      {question.image && <QuestionImage key={question.image.resourceId} image={question.image} scope={scope} />}
      <ChoiceRows options={question.options} multiple={question.kind === 'multiple_choice'} selected={draft.picks[question.id] ?? []} busy={busy} onChange={ids => void persist({ ...draft, picks: { ...draft.picks, [question.id]: ids } })} />
    </> : <>
      <p>{t('quiz.answered', { answered, total: questions.length })}</p>
      <AnswerReview view={view} answers={answers} />
      {needsPresence && <p>{t('solve.presenceInstructions')}</p>}
    </>}
    {failure ? <Alert>{t(`quiz.${failure}`)}</Alert> : <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{saved && t('quiz.savedHere')}</p>}
    <div className="flex flex-wrap gap-2">
      {position > 0 && <Button size="lg" variant="outline" disabled={busy} onClick={() => void persist({ ...draft, position: position - 1 })}>{t('common.back')}</Button>}
      {question ? <Button size="lg" disabled={busy || !draft.picks[question.id]?.length} onClick={() => void persist({ ...draft, position: position + 1 })}>{t(position === questions.length - 1 ? 'quiz.review' : 'quiz.next')}</Button>
        : <Button size="lg" disabled={busy || !questions.length || answered !== questions.length} onClick={() => void finish()}>{t('quiz.submitTeam')}</Button>}
    </div>
  </>
}

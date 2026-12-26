import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useTranslation } from 'react-i18next'
import type { QuizConfig, QuizDefinition, QuizQuestion } from '@pointfinder/api'
import { LoadingState } from '@/components/feedback/LoadingState'
import { LazyRichTextEditor } from '@/components/editor/LazyRichTextEditor'
import { ErrorState } from '@/components/feedback/ErrorState'
import { ChoiceOptionsEditor } from '@/components/inputs/ChoiceOptionsEditor'
import { SaveStatusIndicator } from '@/components/status'
import { Button } from '@/components/ui/button'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { useGameResources } from '@/hooks/queries/useResources'
import { getApiErrorCode, getApiErrorMessage } from '@/lib/api/errors'
import { setupWriteOptions } from '@/lib/api/readiness'
import { quizzesApi } from '@/lib/api/quizzes'
import { useAuthStore } from '@/lib/auth/store'
import { choiceOptionsForType } from '@/lib/choiceOptions'
import type { Challenge, GameStatus } from '@/types'
import type { Resource } from '@/types/resource'
import { draftKey } from '../build/drafts/draftStore'
import { useEntityDraft } from '../build/drafts/useEntityDraft'
import { integer, maxMarks, newQuestion, questionProblem, quizValid, sharedImages } from './quizForm'

interface SetupProps { gameId: string; baseId: string; host: Challenge; status?: GameStatus; compatible: boolean; onEditPoints: () => void }
type Fields = QuizConfig & { revisionId: string | null }
const fieldsOf = (definition: QuizDefinition): Fields => ({ revisionId: definition.revisionId, challengeId: definition.challengeId, questions: definition.questions, minPassMarks: definition.minPassMarks })

export function QuizSetup(props: SetupProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const capability = useQuery({ queryKey: ['quiz-capabilities', props.gameId], queryFn: () => quizzesApi.capabilities(props.gameId), staleTime: 60000 })
  const attached = !!props.host.quizRef
  const enabled = capability.data?.authoringEnabled === true
  if (!attached && capability.isError && !(isAxiosError(capability.error) && capability.error.response?.status === 404)) return <ErrorState title={t('build.quiz.capabilityError')} retryLabel={t('common.retry')} onRetry={() => void capability.refetch()} />
  if (!attached && !enabled) return null
  const editable = enabled && props.status === 'setup' && props.compatible
  // Not possible here: say why to whoever looks for it, without a dead button in everyone's way.
  if (!attached && !props.compatible) return <details className="text-xs text-muted-foreground" data-testid="quiz-setup">
    <summary className="flex min-h-11 cursor-pointer items-center font-medium">{t('build.quiz.whyNot')}</summary>
    <p>{t('build.quiz.incompatible')}</p>
  </details>
  return <section className="mt-4 space-y-2 border-t border-border pt-4" data-testid="quiz-setup">
    <h3 className="text-sm font-semibold">{t('build.quiz.title')} · {props.host.title}</h3>
    <p className="text-xs text-muted-foreground">{t(!props.compatible ? 'build.quiz.incompatible' : props.status !== 'setup' ? 'build.quiz.setupOnly' : capability.isError ? 'build.quiz.capabilityError' : !enabled ? 'build.quiz.disabled' : 'build.quiz.legacyNote')}</p>
    <Button variant="outline" aria-expanded={open} disabled={!attached && !editable} onClick={() => setOpen(!open)}>{t(open ? 'common.close' : attached ? 'build.quiz.open' : 'build.quiz.add')}</Button>
    {open && <QuizDefinitionEditor {...props} editable={editable} canDetach={props.status === 'setup'} onDetached={() => setOpen(false)} />}
  </section>
}

function QuizDefinitionEditor({ gameId, baseId, host, editable: mayEdit, canDetach, status, onEditPoints, onDetached }: SetupProps & { editable: boolean; canDetach: boolean; onDetached: () => void }) {
  const { t, i18n } = useTranslation()
  const cache = useQueryClient()
  const account = useAuthStore(state => state.user?.id)
  const key = ['quizzes', gameId, baseId, 'definition']
  const query = useQuery({ queryKey: key, queryFn: async () => {
    try { return await quizzesApi.definition(gameId, baseId) } catch (error) { if (isAxiosError(error) && error.response?.status === 404) return null; throw error }
  } })
  const resources = useGameResources(gameId)
  const images = sharedImages(gameId, resources.data ?? [])
  const validFields = (fields: QuizConfig) => quizValid(fields, images) && (resources.isSuccess || fields.questions.every(question => !question.image))
  const baseline = useMemo((): Fields | undefined => query.data === undefined ? undefined : query.data ? fieldsOf(query.data) : { challengeId: host.id, questions: [], revisionId: null, minPassMarks: 1 }, [host.id, query.data])
  const [seed] = useState(() => [newQuestion(), newQuestion()])
  const [detachRevision, setDetachRevision] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [closed, setClosed] = useState(false)
  const locked = closed || query.data?.editsLocked === true
  const editable = mayEdit && !locked
  const writes = setupWriteOptions(cache, gameId)
  const onWriteError = (error: unknown) => { if (getApiErrorCode(error) === 'QUIZ_CLOSED') setClosed(true) }
  const save = useMutation({ ...writes, mutationFn: ({ revisionId, ...config }: Fields) => quizzesApi.save(gameId, baseId, config, revisionId),
    onSuccess: async saved => { cache.setQueryData(key, saved); await cache.invalidateQueries({ queryKey: ['challenges', gameId] }) }, onError: onWriteError })
  const draft = useEntityDraft<Fields>({ key: account ? draftKey(account, gameId, 'quiz', `${baseId}:${host.id}`) : null, server: baseline, autosave: false,
    validate: fields => editable && validFields(fields),
    save: async fields => {
      try {
        return fieldsOf(await save.mutateAsync(fields))
      } catch (error) {
        if (isAxiosError(error) && error.response?.status === 412) { await query.refetch(); throw new Error(t('build.quiz.conflict')) }
        throw error
      }
    }, describeError: error => isAxiosError(error) ? getApiErrorMessage(error) : error instanceof Error ? error.message : t('common.unknownError') })
  const detach = useMutation({ ...writes, mutationFn: (revision: string) => quizzesApi.detach(gameId, baseId, revision),
    onSuccess: async () => { draft.discard(); cache.setQueryData(key, null); await cache.invalidateQueries({ queryKey: ['challenges', gameId] }); onDetached() },
    onError: async error => { onWriteError(error); await query.refetch() }, onSettled: async () => { setDetachRevision(null); await writes.onSettled() } })
  if (query.isError && !baseline) return <ErrorState title={t('common.serverError')} retryLabel={t('common.retry')} onRetry={() => void query.refetch()} />
  if (!baseline || !draft.fields) return <LoadingState label={t('common.loading')} />
  const fields = editable ? draft.fields : baseline
  const questions = fields.questions.length ? fields.questions : seed
  const config = { ...fields, questions }
  const valid = validFields(config)
  const busy = draft.status.state === 'saving' || detach.isPending
  const update = (patch: Partial<Fields>) => draft.update({ questions, ...patch })
  const changeQuestion = (id: string, patch: Partial<QuizQuestion>) => update({ questions: questions.map(question => question.id === id ? { ...question, ...patch } : question) })
  const move = (index: number, offset: number) => {
    const ordered = [...questions]; ordered.splice(index + offset, 0, ...ordered.splice(index, 1)); update({ questions: ordered }); setFocusId(questions[index].id)
  }
  const canSave = editable && !busy && valid && !draft.conflict && !query.isError && draft.isDirty
  return <div className="space-y-3 text-sm">
    {locked && status === 'setup' && <p role="status">{t('build.quiz.retainedProgress')}</p>}
    {!editable && draft.isDirty && <details><summary>{t('build.quiz.localDraft')}</summary><DefinitionSummary fields={draft.fields} /><Button variant="outline" onClick={draft.discard}>{t('common.discard')}</Button></details>}
    <div className="flex flex-wrap items-center gap-2"><strong>{t('build.quiz.gamePoints')}: {host.points}</strong>{editable && <Button variant="link" size="sm" onClick={onEditPoints}>{t('common.edit')}</Button>}</div>
    {baseline.revisionId && <p className="break-all text-xs text-muted-foreground">{t('build.quiz.revision', { revision: baseline.revisionId })}</p>}
    {editable && resources.isError && <ErrorState title={t('build.quiz.imageError')} retryLabel={t('common.retry')} onRetry={() => void resources.refetch()} />}
    {editable && resources.isPending && <LoadingState label={t('common.loading')} className="p-2" />}
    {query.isError && <ErrorState title={t('build.quiz.conflict')} retryLabel={t('common.retry')} onRetry={() => void query.refetch()} />}
    {editable ? <fieldset disabled={busy} inert={busy} className="min-w-0 space-y-3">
      {questions.map((question, index) => <fieldset key={question.id} data-testid="quiz-question" tabIndex={-1} ref={node => { if (node && focusId === question.id) { node.focus(); setFocusId(null) } }} className="min-w-0 space-y-2 rounded-md border border-border p-3">
        <legend className="px-1 font-semibold">{t('build.quiz.question', { number: index + 1 })}</legend>
        <LazyRichTextEditor key={draft.generation} restricted content={question.promptHtml} placeholder={t('build.quiz.prompt')} onChange={promptHtml => changeQuestion(question.id, { promptHtml })} />
        <label className="block">{t('build.editor.answerType')} <select value={question.kind} onChange={event => { const kind = event.target.value as QuizQuestion['kind']; changeQuestion(question.id, { kind, options: choiceOptionsForType(kind, question.options)! }) }}>
          {(['single_choice', 'multiple_choice'] as const).map(kind => <option key={kind} value={kind}>{t(`build.editor.${kind}`)}</option>)}
        </select></label>
        <ChoiceOptionsEditor showGradingNote={false} answerType={question.kind} options={question.options} onChange={options => changeQuestion(question.id, { options })} />
        <label className="block">{t('build.quiz.questionWeight')}<Input type="number" min={1} max={100} step={1} value={question.weight || ''} onChange={event => changeQuestion(question.id, { weight: Number(event.target.value) })} /></label>
        <label className="block">{t('build.quiz.image')} <select className="max-w-full" value={question.image?.resourceId ?? ''} onChange={event => changeQuestion(question.id, { image: event.target.value ? { resourceId: event.target.value, alt: '' } : null })}>
          <option value="">{t('build.quiz.noImage')}</option>
          {question.image && !images.some(image => image.id === question.image!.resourceId) && <option value={question.image.resourceId}>{t(resources.isPending ? 'common.loading' : resources.isError ? 'build.quiz.imageError' : 'build.quiz.missingImage')}</option>}
          {images.map(image => <option key={image.id} value={image.id}>{image.name}</option>)}
        </select></label>
        {question.image && <label className="block">{t('build.quiz.alt')}<Input value={question.image.alt} maxLength={500} onChange={event => changeQuestion(question.id, { image: { resourceId: question.image!.resourceId, alt: event.target.value } })} /></label>}
        <QuestionError question={question} images={images} imagesLoaded={resources.isSuccess} />
        <div className="flex flex-wrap gap-2">{[-1, 1].map(offset => <Button key={offset} variant="outline" size="sm" disabled={index + offset < 0 || index + offset >= questions.length} onClick={() => move(index, offset)}>{t(offset < 0 ? 'build.quiz.up' : 'build.quiz.down')}</Button>)}
          <Button variant="ghost" size="sm" disabled={questions.length <= 2} onClick={() => update({ questions: questions.filter(other => other.id !== question.id) })}>{t('common.remove')}</Button></div>
      </fieldset>)}
      <Button variant="outline" disabled={questions.length >= 20} onClick={() => { const question = newQuestion(); update({ questions: [...questions, question] }); setFocusId(question.id) }}>{t('build.quiz.addQuestion')}</Button>
      <label className="block">{t('build.quiz.minPassMarks')}<Input type="number" min={1} max={maxMarks(config)} step={1} value={fields.minPassMarks || ''} onChange={event => update({ minPassMarks: Number(event.target.value) })} /></label>
      {!integer(fields.minPassMarks, maxMarks(config)) && <p role="status">{t('build.quiz.thresholdInvalid')}</p>}
    </fieldset> : <DefinitionSummary fields={baseline} />}
    <p>{t('build.quiz.maximum', { count: maxMarks(config) })}</p>
    {editable && new Blob([JSON.stringify(config)]).size > 262144 && <p role="alert">{t('build.quiz.tooLarge')}</p>}
    {editable && <>
      {draft.conflict && <details><summary>{t('build.quiz.compare')}</summary><DefinitionSummary fields={baseline} /></details>}
      <SaveStatusIndicator state={draft.conflict ? 'conflict' : draft.status.state} error={draft.status.error} onDiscard={draft.discard} onUseLatest={draft.discard} onKeepMine={() => { draft.keepMine(); update({ revisionId: baseline.revisionId }) }} onRetry={canSave ? () => void draft.saveNow() : undefined} />
      {draft.status.savedAt && <time>{new Date(draft.status.savedAt).toLocaleTimeString(i18n.resolvedLanguage)}</time>}
      <Button disabled={!canSave} onClick={() => void draft.saveNow()}>{t('build.quiz.save')}</Button>
    </>}
    {canDetach && !locked && baseline.revisionId && <Button variant="outline" disabled={busy || draft.conflict || query.isError} onClick={() => setDetachRevision(baseline.revisionId)}>{t('build.quiz.detach')}</Button>}
    {detach.isError && <p role="alert">{getApiErrorMessage(detach.error, t('build.quiz.conflict'))}</p>}
    <ConfirmDeleteDialog open={!!detachRevision && !locked} title={t('build.quiz.detach')} description={t('build.quiz.detachWarning')} confirmLabel={t('build.quiz.detach')} onCancel={() => setDetachRevision(null)} onConfirm={() => { if (canDetach && !locked && detachRevision && !busy) detach.mutate(detachRevision) }} />
  </div>
}

function QuestionError({ question, images, imagesLoaded }: { question: QuizQuestion; images: Resource[]; imagesLoaded: boolean }) {
  const { t } = useTranslation()
  const problem = questionProblem(question, images)
  if (!imagesLoaded && problem === 'missingImage') return null
  return problem && <p className="text-xs text-destructive" role="status">{t(`build.quiz.${problem}`)}</p>
}

export function DefinitionSummary({ fields }: { fields: Fields }) {
  const { t } = useTranslation()
  return <div className="space-y-2"><p>{t('build.quiz.minPassMarks')}: {fields.minPassMarks}</p><ol className="list-decimal pl-5">{fields.questions.map(question => <li key={question.id}>
    {new DOMParser().parseFromString(question.promptHtml, 'text/html').body.textContent} · {t(`build.editor.${question.kind}`)} · {t('build.quiz.questionWeight')}: {question.weight}
    {question.image && <p>{t('build.quiz.image')}: {question.image.alt}</p>}
    <ul>{question.options.map((option, index) => <li key={option.id ?? index}>{option.text}{option.correct && ` · ${t('submissions.correctOption')}`}</li>)}</ul>
  </li>)}</ol></div>
}

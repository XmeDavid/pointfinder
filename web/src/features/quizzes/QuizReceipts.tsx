import { useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { QuizAttempt, QuizAudit, QuizDefinition, QuizStatus } from '@pointfinder/api'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { StatusBadge, SyncStatusBadge } from '@/components/status'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useGame } from '@/hooks/queries/useGames'
import { useTeams } from '@/hooks/queries/useTeams'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { getApiErrorMessage } from '@/lib/api/errors'
import { quizzesApi } from '@/lib/api/quizzes'
import { teamsApi } from '@/lib/api/teams'
import { ChoiceReview } from '../review/ChoiceReview'

interface ReceiptProps { gameId: string; baseId: string; teamId?: string; disconnected?: boolean }
const statusKeys = { not_received: 'notReceived', passed: 'passed', failed: 'failed', retry_granted: 'retryGranted', rescued: 'rescued' } as const
const actionKeys = { retry: 'grantRetry', pass: 'overridePass', fail: 'overrideFail', swap: 'swap', rescue: 'markComplete' } as const
type ActionKind = QuizAudit['kind']
interface Decision { kind: ActionKind; attempt?: string; requestKey: string; run: string; slot: number; reason: string }

export function QuizReceipts({ gameId, baseId, teamId, disconnected }: ReceiptProps) {
  const { t } = useTranslation()
  const { data: teams } = useTeams(gameId)
  const { data: game } = useGame(gameId)
  const online = useOnlineStatus()
  const [selected, setSelected] = useState('')
  const rows = useQuery({ queryKey: ['quizzes', gameId, baseId, 'teams'], queryFn: async () => {
    const statuses: QuizStatus[] = []
    let cursor: string | undefined
    do {
      const page = await quizzesApi.teams(gameId, baseId, cursor, 100)
      statuses.push(...page.items); cursor = page.nextCursor ?? undefined
    } while (cursor)
    return statuses
  }, refetchInterval: disconnected ? 15000 : false })
  const visible = rows.data?.filter(row => !teamId || row.teamId === teamId)
  return <section className="space-y-3 text-sm" data-testid="quiz-receipts">
    <header className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{t('monitor.quiz.title')}</h3><SyncStatusBadge status={!online || disconnected ? 'offline' : rows.isError ? 'sync_failed' : 'online'} /></header>
    {(!online || disconnected || rows.isError) && <p role="status" className="text-xs text-warning">{t('monitor.quiz.stale')}</p>}
    {rows.isError && <ErrorState title={t('monitor.quiz.loadError')} onRetry={() => void rows.refetch()} retryLabel={t('common.retry')} />}
    {rows.isPending && <LoadingState label={t('common.loading')} />}
    {!rows.isError && visible?.length === 0 && <EmptyState density="compact" title={t('monitor.quiz.noTeams')} />}
    {visible?.map(row => {
      const expanded = (teamId || selected) === row.teamId
      const name = teams?.find(team => team.id === row.teamId)?.name ?? row.teamId
      return <section key={row.teamId} className="space-y-2 rounded-md border border-border p-2">
        <div className="flex flex-wrap items-center gap-2">{teamId ? <strong>{name}</strong> : <Button variant="outline" aria-expanded={expanded} onClick={() => setSelected(expanded ? '' : row.teamId)}>{name}</Button>}
          <StatusBadge tone={row.state === 'passed' ? 'success' : row.state === 'failed' ? 'warning' : 'info'} label={t(`monitor.quiz.${statusKeys[row.state]}`)} />
          {row.duplicateCount > 0 && <StatusBadge tone="warning" label={t('monitor.quiz.duplicateCount', { count: row.duplicateCount })} />}
        </div>
        {row.lastReceivedAt && <p className="text-xs">{t('monitor.quiz.receivedAt', { time: new Date(row.lastReceivedAt).toLocaleString() })}</p>}
        {expanded && <TeamAttempts key={`${baseId}:${row.teamId}:${row.runId}`} gameId={gameId} baseId={baseId} row={row} teamName={name} writable={game?.status === 'live' && online && !rows.isError} disconnected={disconnected} />}
      </section>
    })}
  </section>
}

function TeamAttempts({ gameId, baseId, row, teamName, writable, disconnected }: ReceiptProps & { row: QuizStatus; teamName: string; writable: boolean }) {
  const { t } = useTranslation()
  const cache = useQueryClient()
  const [decision, setDecision] = useState<Decision | null>(null)
  const details = useInfiniteQuery({ queryKey: ['quizzes', gameId, baseId, 'attempts', row.teamId, row.runId], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => quizzesApi.attempts(gameId, row.teamId, baseId, pageParam), getNextPageParam: page => page.nextCursor ?? undefined, refetchInterval: disconnected ? 15000 : false })
  const first = details.data?.pages[0]
  const [sent, setSent] = useState(false)
  const mutation = useMutation({ mutationFn: async (action: Decision) => {
    const body = { requestKey: action.requestKey, reason: action.reason.trim(), runId: action.run, expectedSlotVersion: action.slot }
    if (action.kind === 'rescue') return teamsApi.markCompleted(gameId, row.teamId, baseId, { challengeId: first!.definition.challengeId, quizRunId: action.run, expectedQuizSlotVersion: action.slot, reason: body.reason })
    if (action.kind === 'retry') return quizzesApi.grant(gameId, row.teamId, baseId, body)
    return quizzesApi.decide(gameId, row.teamId, baseId, action.attempt!, action.kind, body)
  }, onSuccess: () => setDecision(null), onSettled: async () => {
    await Promise.all([['quizzes', gameId, baseId], ['submissions', gameId], ...['progress', 'dashboard', 'leaderboard', 'activity'].map(view => ['monitoring', view, gameId])].map(queryKey => cache.invalidateQueries({ queryKey })))
  } })
  const open = (kind: ActionKind, attempt?: string) => {
    mutation.reset(); setSent(false); setDecision({ kind, attempt, reason: '', requestKey: crypto.randomUUID(), slot: row.slotVersion, run: row.runId })
  }
  const close = () => { if (!mutation.isPending) setDecision(null) }
  const stale = decision && (decision.slot !== row.slotVersion || decision.run !== row.runId)
  const canAct = writable && !details.isError && !mutation.isPending
  return <div className="space-y-3">
    {details.isError && <ErrorState title={t('monitor.quiz.loadError')} retryLabel={t('common.retry')} onRetry={() => void details.refetch()} />}
    {details.isPending && <LoadingState label={t('common.loading')} />}
    {first && <>
      <div className="flex flex-wrap gap-2">{row.state === 'failed' && <Button variant="outline" disabled={!canAct} onClick={() => open('retry')}>{t('monitor.quiz.grantRetry')}</Button>}
        {!row.completionSubmissionId && <Button variant="outline" disabled={!canAct} onClick={() => open('rescue')}>{t('monitor.quiz.markComplete')}</Button>}</div>
      {!details.isError && !first.items.length && <EmptyState density="compact" title={t('monitor.quiz.noAttempts')} />}
      {details.data?.pages.map(page => page.items.map(attempt => <Attempt key={attempt.attemptId} attempt={attempt} definition={page.definition} canAct={canAct} decide={open} />))}
      {details.hasNextPage && <Button variant="outline" loading={details.isFetchingNextPage} onClick={() => void details.fetchNextPage()}>{t('monitor.quiz.more')}</Button>}
      {first.actions.length > 0 && <section><h4 className="font-semibold">{t('monitor.quiz.audit')}</h4><ul className="divide-y divide-border">{first.actions.map(action => <li key={action.actionId} className="break-words py-1 text-xs">
        <strong>{t(`monitor.quiz.${actionKeys[action.kind]}`)}</strong> · {action.actorName} · <time dateTime={action.createdAt}>{new Date(action.createdAt).toLocaleString()}</time><p>{action.reason}</p>
        {action.attemptId && <p className="break-all text-muted-foreground">{t('monitor.quiz.attemptId', { id: action.attemptId })}</p>}
      </li>)}</ul></section>}
    </>}
    {decision && <Dialog open onOpenChange={value => { if (!value) close() }}><DialogContent onClose={close}>
      <DialogHeader><DialogTitle>{t(`monitor.quiz.${actionKeys[decision.kind]}`)} · {teamName}</DialogTitle><DialogDescription>{t('monitor.quiz.confirmEffect')}</DialogDescription></DialogHeader>
      {decision.attempt && <p className="break-all text-xs">{t('monitor.quiz.attemptId', { id: decision.attempt })}</p>}
      <label className="block text-sm">{t('monitor.quiz.reason')}<textarea rows={3} maxLength={500} className="block w-full rounded-md border border-input bg-background p-2" value={decision.reason} disabled={sent} onChange={event => setDecision({ ...decision, reason: event.target.value })} /></label>
      {mutation.isError && <p role="alert">{getApiErrorMessage(mutation.error, t('common.serverError'))}</p>}
      {stale && <p role="alert">{t('monitor.quiz.changed')}</p>}
      <DialogFooter><Button variant="outline" onClick={close} disabled={mutation.isPending}>{t('common.cancel')}</Button>
        <Button disabled={!decision.reason.trim() || !canAct || !!stale} loading={mutation.isPending} onClick={() => { setSent(true); mutation.mutate(decision) }}>{t('monitor.quiz.confirm')}</Button></DialogFooter>
    </DialogContent></Dialog>}
  </div>
}

function Attempt({ attempt, definition, canAct, decide }: { attempt: QuizAttempt; definition: QuizDefinition; canAct: boolean; decide: (kind: ActionKind, id: string) => void }) {
  const { t } = useTranslation()
  const matches = attempt.revisionId === definition.revisionId
  return <article className="space-y-2 border-t border-border pt-3" data-testid="quiz-attempt">
    <header className="flex flex-wrap gap-2"><strong>{t(attempt.effectivePass ? 'monitor.quiz.passed' : 'monitor.quiz.failed')}</strong>
      <StatusBadge label={t(attempt.counted ? 'monitor.quiz.counted' : 'monitor.quiz.notCounted')} />
      {attempt.receivedAsDuplicate && <StatusBadge tone="warning" label={t('monitor.quiz.duplicate')} />}</header>
    <p className="text-xs">{attempt.actorName} · {new Date(attempt.receivedAt).toLocaleString()} · {t('monitor.quiz.grade', { earned: attempt.earnedMarks, total: attempt.maxMarks })}</p>
    {attempt.passed !== attempt.effectivePass && <p className="text-xs">{t('monitor.quiz.originalGrade', { result: t(attempt.passed ? 'monitor.quiz.passed' : 'monitor.quiz.failed') })}</p>}
    <details><summary className="cursor-pointer">{t('monitor.quiz.answers')}</summary><p className="break-all text-xs">{t('monitor.quiz.attemptId', { id: attempt.attemptId })}</p>
      {matches && <p>{t('build.quiz.minPassMarks')}: {definition.minPassMarks}</p>}{matches ? definition.questions.map(question => {
      const answer = attempt.questions.find(item => item.questionId === question.id)
      return <section className="my-2" key={question.id}><h5 className="font-medium">{new DOMParser().parseFromString(question.promptHtml, 'text/html').body.textContent}</h5>
        {answer && <><p className="text-xs">{t('monitor.quiz.grade', { earned: answer.earnedMarks, total: question.weight })}</p><ChoiceReview options={question.options} selectedOptionIds={answer.selectedOptionIds} /></>}
      </section>
    }) : <p>{t('monitor.quiz.revisionMismatch')}</p>}</details>
    <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={!canAct || !matches} onClick={() => decide(attempt.effectivePass ? 'fail' : 'pass', attempt.attemptId)}>{t(attempt.effectivePass ? 'monitor.quiz.overrideFail' : 'monitor.quiz.overridePass')}</Button>
      {!attempt.counted && <Button size="sm" variant="outline" disabled={!canAct || !matches} onClick={() => decide('swap', attempt.attemptId)}>{t('monitor.quiz.swap')}</Button>}</div>
  </article>
}

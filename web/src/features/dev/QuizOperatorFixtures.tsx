import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { QuizAttempt, QuizAudit, QuizDefinition, QuizStatus } from '@pointfinder/api'
import { Button } from '@/components/ui/button'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { Attempt, QuizDecisionDialog, QuizReceiptList } from '../quizzes/QuizReceipts'
import { DefinitionSummary } from '../quizzes/QuizSetup'

const team = { id: 'demo-team', name: 'Die Pfadfinderinnen und Pfadfinder vom großen Waldsee und dem alten Aussichtsturm' }
const receivedAt = '2026-12-02T12:00:00Z'
const definition: QuizDefinition = { quizId: 'demo', baseId: 'wald', challengeId: 'waldsee', revisionId: 'demo-r1', minPassMarks: 3,
  questions: ['Welcher Baum wächst am Waldsee?', 'Welcher Vogel lebt im Wald?'].map((promptHtml, index) => ({ id: String(index), promptHtml, weight: 2, kind: 'single_choice',
    options: [{ id: 'a', text: index ? 'Eichelhäher' : 'Stieleiche', correct: true }, { id: 'b', text: index ? 'Silbermöwe' : 'Dattelpalme', correct: false }] })) }
const row: QuizStatus = { teamId: team.id, runId: 'demo-run', state: 'failed', slotVersion: 2, attemptsUsed: 1, attemptsRemaining: 0, duplicateCount: 1, lastReceivedAt: receivedAt, completionSubmissionId: null }
const attempts: QuizAttempt[] = [false, true].map(duplicate => ({ attemptId: duplicate ? 'demo-2' : 'demo-1', counted: !duplicate, receivedAsDuplicate: duplicate, effectivePass: duplicate, passed: duplicate,
  revisionId: definition.revisionId, actorName: duplicate ? 'Anna' : 'Max', receivedAt, earnedMarks: duplicate ? 4 : 0, maxMarks: 4, slotVersionUsed: 1,
  questions: definition.questions.map(question => ({ questionId: question.id, selectedOptionIds: [duplicate ? 'a' : 'b'], earnedMarks: duplicate ? 2 : 0 })) }))

export function QuizOperatorFixtures() {
  const { t } = useTranslation()
  const [state, setState] = useState('receipts')
  const [detach, setDetach] = useState(false)
  const [decision, setDecision] = useState<{ kind: QuizAudit['kind']; attempt: string; reason: string } | null>(null)
  return <div className="grid gap-4 lg:grid-cols-2">
    <section className="min-w-0 space-y-2 rounded-md border border-border p-3">
      <h3 className="font-semibold">{t('build.quiz.title')}</h3>
      <strong>{t('build.quiz.gamePoints')}: 40</strong><DefinitionSummary fields={definition} />
      <Button variant="outline" onClick={() => setDetach(true)}>{t('build.quiz.detach')}</Button>
      <ConfirmDeleteDialog open={detach} title={t('build.quiz.detach')} description={t('build.quiz.detachWarning')} confirmLabel={t('build.quiz.detach')} onCancel={() => setDetach(false)} onConfirm={() => setDetach(false)} />
    </section>
    <section className="min-w-0 space-y-2 rounded-md border border-border p-3">
      <label className="block">{t('admin.status')} <select className="max-w-full" value={state} onChange={event => setState(event.target.value)}>
        {Object.entries({ receipts: 'monitor.quiz.title', stale: 'monitor.quiz.stale', empty: 'monitor.quiz.noTeams', error: 'monitor.quiz.loadError' }).map(([value, key]) => <option value={value} key={value}>{t(key)}</option>)}
      </select></label>
      <QuizReceiptList rows={state === 'empty' || state === 'error' ? [] : [row]} teams={[team]} offline={state === 'stale'} error={state === 'error'} retry={() => setState('receipts')}
        renderTeam={() => attempts.map(attempt => <Attempt key={attempt.attemptId} attempt={attempt} definition={definition} canAct={state === 'receipts'} decide={(kind, id) => setDecision({ kind, attempt: id, reason: '' })} />)} />
      {decision && <QuizDecisionDialog {...decision} teamName={team.name} close={() => setDecision(null)} edit={reason => setDecision({ ...decision, reason })} confirm={() => setDecision(null)} />}
    </section>
  </div>
}

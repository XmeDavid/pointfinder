import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuizConfig, QuizDefinition } from '@pointfinder/api'
import { server } from '@/test/msw/server'
import i18n from '@/i18n'
import { createMockChallenge } from '@/test/factories/challenge'
import { useAuthStore } from '@/lib/auth/store'
import { useDraftStore } from '../build/drafts/draftStore'
import { QuizReceipts } from './QuizReceipts'
import { QuizSetup } from './QuizSetup'
import { newQuestion } from './quizForm'

vi.mock('@/components/editor/RichTextEditor', () => ({ RichTextEditor: ({ content, onChange }: { content: string; onChange: (text: string) => void }) => <textarea aria-label="Prompt" value={content} onChange={event => onChange(event.target.value)} /> }))

const host = createMockChallenge({ id: 'host', gameId: 'game', points: 40, quizRef: { quizId: 'quiz', revisionId: 'r1' } })
const base = '/api/games/game/bases/base/quiz'
const team = '/api/games/game/teams/team/bases/base'
const definition = (): QuizDefinition => ({ quizId: 'quiz', revisionId: 'r1', baseId: 'base', challengeId: 'host', minPassMarks: 2,
  questions: ['Tree?', 'Bird?'].map(promptHtml => ({ ...newQuestion(), promptHtml, options: [{ id: 'oak', text: 'Oak', correct: true }, { id: 'elm', text: 'Elm', correct: false }] })) })
function show(component: ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{component}</QueryClientProvider>)
}
beforeEach(() => {
  useAuthStore.setState({ user: { id: 'operator', email: 'operator@example.test', name: 'Operator', role: 'operator', createdAt: '' } })
  server.use(http.get('*/api/games/game/quizzes/capabilities', () => HttpResponse.json({ authoringEnabled: true })),
    http.get('*/api/games/game/resources', () => HttpResponse.json([])), http.get('*/api/games/game', () => HttpResponse.json({ id: 'game', status: 'live' })),
    http.get('*/api/games/game/teams', () => HttpResponse.json([{ id: 'team', name: 'Falcons' }])))
})

describe('organizer authoring', () => {
  it('shows the server definition without editing controls outside setup, even when authoring is disabled', async () => {
    server.use(http.get('*/api/games/game/quizzes/capabilities', () => HttpResponse.json({ authoringEnabled: false })), http.get(`*${base}`, () => HttpResponse.json(definition())))
    show(<QuizSetup gameId="game" baseId="base" host={host} status="live" compatible onEditPoints={vi.fn()} />)
    fireEvent.click(await screen.findByText('View quiz'))
    await screen.findByText('Server revision: r1'); expect(screen.getByText(/read-only after setup/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument(); expect(screen.queryByText('Detach quiz')).not.toBeInTheDocument()
  })

  it('blocks a missing image until removed, and requires confirmation to detach', async () => {
    const quiz = definition(); quiz.questions[0].image = { resourceId: 'gone', alt: 'Oak' }
    const detached = vi.fn()
    server.use(http.get(`*${base}`, () => HttpResponse.json(quiz)), http.delete(`*${base}`, ({ request }) => { detached(request.headers.get('If-Match')); return new HttpResponse(null, { status: 204 }) }))
    show(<QuizSetup gameId="game" baseId="base" host={host} status="setup" compatible onEditPoints={vi.fn()} />)
    fireEvent.click(await screen.findByText('View quiz')); await screen.findByText('Server revision: r1')
    fireEvent.change(screen.getByLabelText('Minimum marks to pass'), { target: { value: '1' } }); expect(screen.getByText('Save quiz')).toBeDisabled()
    fireEvent.change(screen.getAllByLabelText('Shared game image')[0], { target: { value: '' } }); expect(screen.getByText('Save quiz')).toBeEnabled()
    fireEvent.click(screen.getByText('Detach quiz')); expect(detached).not.toHaveBeenCalled(); fireEvent.click(screen.getByTestId('confirm-action-btn'))
    await waitFor(() => expect(detached).toHaveBeenCalledWith('"r1"'))
  })
  it('keeps the draft after a conflicting save, compares revisions and only retries after an explicit choice', async () => {
    const requests: Array<{ revision: string | null; config: QuizConfig }> = []
    let saved = definition()
    server.use(http.get(`*${base}`, () => HttpResponse.json(saved)), http.put(`*${base}`, async ({ request }) => {
      requests.push({ revision: request.headers.get('If-Match'), config: await request.json() as QuizConfig })
      if (requests.length === 1) { saved = { ...saved, revisionId: 'r2', minPassMarks: 1 }; return new HttpResponse(null, { status: 412 }) }
      saved = { ...saved, ...requests[1].config, revisionId: 'r3' }; return HttpResponse.json(saved)
    }))
    show(<QuizSetup gameId="game" baseId="base" host={host} status="setup" compatible onEditPoints={vi.fn()} />)
    fireEvent.click(await screen.findByText('View quiz'))
    const marks = (await screen.findAllByLabelText('Question marks'))[0]
    expect(screen.getByText('Game points on pass: 40')).toBeInTheDocument()
    fireEvent.change(marks, { target: { value: '3' } }); fireEvent.click(screen.getByText('Save quiz'))
    fireEvent.click(await screen.findByText('Compare with the server version'))
    expect(screen.getByText('Server revision: r2')).toBeInTheDocument(); expect(marks).toHaveValue(3)
    expect(screen.getByText('Save quiz')).toBeDisabled(); expect(requests).toHaveLength(1)
    fireEvent.click(screen.getByTestId('save-status-keep')); fireEvent.click(screen.getByText('Save quiz'))
    await screen.findByText('Server revision: r3')
    expect(requests.map(request => request.revision)).toEqual(['"r1"', '"r2"'])
    expect(requests[1].config.questions[0].weight).toBe(3); expect(requests[1].config).not.toHaveProperty('points')
    expect(Object.values(useDraftStore.getState().records).filter(Boolean)).toHaveLength(0)
  })
  it('preserves the local draft for inspection and explicit discard after a retained-run lock', async () => {
    server.use(http.get(`*${base}`, () => HttpResponse.json(definition())), http.put(`*${base}`, () => HttpResponse.json({ code: 'QUIZ_CLOSED' }, { status: 409 })))
    show(<QuizSetup gameId="game" baseId="base" host={host} status="setup" compatible onEditPoints={vi.fn()} />)
    fireEvent.click(await screen.findByText('View quiz')); fireEvent.change(await screen.findByLabelText('Minimum marks to pass'), { target: { value: '1' } })
    fireEvent.click(screen.getByText('Save quiz')); await screen.findByText(/read-only because the base has progress/)
    expect(screen.queryByRole('button', { name: 'Detach quiz' })).toBeNull(); expect(screen.queryByRole('button', { name: 'Save quiz' })).toBeNull()
    fireEvent.click(screen.getByText('View unsaved local quiz')); expect(screen.getByText('Minimum marks to pass: 1')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' })); expect(screen.queryByText('View unsaved local quiz')).toBeNull()
  })
})

describe('operator receipts', () => {
  function fixture(mismatch = false, laterSlot?: number) {
    const quiz = definition()
    const action = vi.fn()
    const attempt = { attemptId: 'first', counted: true, passed: false, effectivePass: false, receivedAsDuplicate: false, receivedAt: '2026-01-01T12:00:00Z', actorName: 'Phone A', earnedMarks: 0, maxMarks: 2, revisionId: mismatch ? 'older' : quiz.revisionId,
      questions: quiz.questions.map(question => ({ questionId: question.id, selectedOptionIds: ['elm'], earnedMarks: 0 })) }
    server.use(http.get(`*${base}/teams`, () => HttpResponse.json({ items: [{ teamId: 'team', runId: 'run', slotVersion: 3, state: 'failed', duplicateCount: 1, completionSubmissionId: null }], nextCursor: null })),
      http.get(`*${team}/quiz/attempts`, ({ request }) => new URL(request.url).searchParams.has('cursor')
        ? HttpResponse.json({ runId: 'run', slotVersion: laterSlot, definition: quiz, items: [{ ...attempt, attemptId: 'late-page' }], nextCursor: null, actions: [] })
        : HttpResponse.json({ runId: 'run', slotVersion: 3, definition: quiz, items: [attempt, { ...attempt, attemptId: 'duplicate', actorName: 'Phone B', counted: false, effectivePass: true, receivedAsDuplicate: true }], nextCursor: laterSlot ? 'next' : null,
        actions: [{ actionId: 'audit', kind: 'retry', reason: 'Reader failed', actorName: 'Previous operator', createdAt: attempt.receivedAt }] })),
      http.post(/\/api\/games\/game\/teams\/team\/bases\/base\/.+/, async ({ request }) => { action(new URL(request.url).pathname, await request.json()); return HttpResponse.json({}) }))
    show(<QuizReceipts gameId="game" baseId="base" teamId="team" disconnected />)
    return action
  }
  it.each([
    ['Grant one more attempt', '/quiz/retry-grants'], ['Mark complete', '/mark-completed'], ['Override to pass', '/quiz/attempts/first/pass'],
    ['Override to fail', '/quiz/attempts/duplicate/fail'], ['Use this attempt instead', '/quiz/attempts/duplicate/swap'],
  ])('confirms %s with a reason and fences it to the displayed run and slot', async (label, endpoint) => {
    const action = fixture()
    fireEvent.click(await screen.findByRole('button', { name: label }))
    const dialog = within(screen.getByRole('dialog')); const confirm = dialog.getByRole('button', { name: 'Confirm action' })
    expect(confirm).toBeDisabled(); fireEvent.change(dialog.getByRole('textbox'), { target: { value: '  Reviewed in person  ' } }); fireEvent.click(confirm)
    await waitFor(() => expect(action).toHaveBeenCalledWith(team + endpoint, endpoint === '/mark-completed' ? { challengeId: 'host', quizRunId: 'run', expectedQuizSlotVersion: 3, reason: 'Reviewed in person' } : { requestKey: expect.any(String), runId: 'run', expectedSlotVersion: 3, reason: 'Reviewed in person' }))
    expect(screen.getByText(/Previous operator/)).toBeInTheDocument(); expect(screen.getByText('Reader failed')).toBeInTheDocument()
  })
  it.each([false, true])('never edits keys or substitutes a later revision (mismatch: %s)', async mismatch => {
    fixture(mismatch)
    const attempt = within((await screen.findAllByTestId('quiz-attempt'))[0]); fireEvent.click(attempt.getByText('Answers and grading key'))
    expect(attempt.queryByRole('checkbox')).not.toBeInTheDocument(); expect(attempt.queryByRole('radio')).not.toBeInTheDocument()
    expect(attempt.queryAllByTestId('choice-review')).toHaveLength(mismatch ? 0 : 2)
    expect(screen.getByText(/Live updates interrupted/)).toBeInTheDocument()
    if (mismatch) expect(attempt.getByRole('button', { name: 'Override to pass' })).toBeDisabled()
  })
  it('requires a fresh review if any page belongs to a different slot', async () => {
    fixture(false, 4)
    const swap = await screen.findByRole('button', { name: 'Use this attempt instead' }); expect(swap).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: i18n.t('monitor.quiz.more') }))
    await waitFor(() => expect(swap).toBeDisabled()); expect(screen.getByRole('button', { name: 'Grant one more attempt' })).toBeDisabled()
  })
  it.each(['en', 'pt', 'de'])('formats the audit timestamp for the selected %s language', async language => {
    try {
      await i18n.changeLanguage(language); fixture()
      const audit = (await screen.findByText('Reader failed')).closest('li')!
      expect(audit.querySelector('time')?.textContent).toBe(new Date('2026-01-01T12:00:00Z').toLocaleString(language))
    } finally { await i18n.changeLanguage('en') }
  })
})

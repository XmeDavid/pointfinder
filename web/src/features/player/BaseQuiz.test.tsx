import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, it, vi } from 'vitest'
import { ApiError, type QuizPlayerView } from '@pointfinder/api'
import { server } from '@/test/msw/server'
import { memoryPlatform, playerAuth, renderPlayer } from './test/renderPlayer'
import BaseScreen from './BaseScreen'
import { quizDraftKey, quizProjectionKey, readPlayerQuiz } from '@/app/player/quizStorage'

const scope = { gameId: 'g1', teamId: 'team1', playerId: 'p1', baseId: 'b1' }
const quiz = { quizId: 'quiz', revisionId: 'revision' }
const question = { id: 'first', promptHtml: '<p>Which trail?</p>', kind: 'single_choice' as const, options: [{ id: 'oak', text: 'Oak' }, { id: 'elm', text: 'Elm' }] }
const playerView: QuizPlayerView = { ...quiz, baseId: 'b1', challengeId: 'host', runId: 'run', team: { state: 'available', slotVersion: 1, attemptsRemaining: 1 }, questions: [question, { ...question, id: 'second', kind: 'multiple_choice', promptHtml: '<p>Which trees?</p>' }] }
const url = '/api/player/games/g1/bases/b1/quiz'
function fixture(view: QuizPlayerView = playerView, hidden = false, gameStatus = 'live') {
  const progress = hidden ? [] : [{ baseId: 'b1', status: 'checked_in', checkedInAt: '2026-12-02T12:00:00Z', challengeId: 'host', challengeTitle: 'Trail quiz' }]
  const read = vi.fn(() => HttpResponse.json(view))
  server.use(http.get('/api/player/games/g1/data', () => HttpResponse.json({ progress, bases: [{ id: 'b1', hidden, fixedChallengeId: 'host' }], assignments: [], challenges: [{ id: 'host', title: 'Trail quiz', answerType: 'text', quizRef: quiz }] })),
    http.get('/api/games/g1/snapshot', () => HttpResponse.json({ stateVersion: 1, game: { id: 'g1', status: gameStatus }, team: { id: 'team1' }, progress, submissions: [], uploadSessions: [] })),
    http.get(url, read))
  return read
}
const options = { route: '/base/b1', path: '/base/:baseId' }

it('restores question, picks and review, then durably enqueues just one final answer set', { timeout: 20_000 }, async () => {
  fixture()
  const platform = await memoryPlatform(), user = userEvent.setup()
  server.use(http.post(`${url}/attempts`, () => HttpResponse.error()))
  async function openQuiz() {
    const { services } = await renderPlayer(<BaseScreen />, { ...options, platform })
    const card = within(await screen.findByTestId('player-base-quiz', {}, { timeout: 4000 }))
    return { services, card }
  }

  async function selectAndPersist(control: HTMLElement) {
    await act(async () => { fireEvent.click(control) })
  }

  const initial = await openQuiz()
  await selectAndPersist(await initial.card.findByLabelText('Oak'))
  await selectAndPersist(initial.card.getByText('Next', { selector: 'button' }))
  await selectAndPersist(initial.card.getByLabelText('Elm'))
  cleanup()

  const { services, card } = await openQuiz()
  expect(await card.findByRole('checkbox', { name: 'Elm' })).toBeChecked()
  await selectAndPersist(card.getByText('Back', { selector: 'button' }))
  expect(await card.findByRole('radio', { name: 'Oak' })).toBeChecked()
  await selectAndPersist(card.getByText('Next', { selector: 'button' }))
  await selectAndPersist(card.getByText('Review answers', { selector: 'button' }))
  expect(card.getByRole('heading', { name: 'Review answers' })).toHaveFocus()
  expect(screen.getByText('2 of 2 questions answered')).toBeVisible()
  expect(await services.queue.list()).toEqual([])
  const insert = vi.spyOn(platform.queue, 'insert')
  insert.mockRejectedValueOnce(new Error('Full'))
  await user.click(card.getByRole('button', { name: 'Send for the team' }))
  expect(await screen.findByText(/Nothing was sent/)).toBeVisible()
  const draft = await platform.cache.load<{ id: string }>(quizDraftKey(scope, { ...playerView, expectedSlotVersion: 1 }))
  expect(draft?.snapshot.id).toBeTruthy()
  await user.dblClick(card.getByRole('button', { name: 'Send for the team' }))
  await waitFor(() => expect(card.getByRole('status')).toHaveTextContent('Your answers are queued on this device.'))
  expect(insert).toHaveBeenCalledTimes(2)
  expect(await services.queue.list()).toMatchObject([{ id: draft!.snapshot.id, submissionKind: 'base_quiz', quizAttempt: { answers: [{ questionId: 'first', selectedOptionIds: ['oak'] }, { questionId: 'second', selectedOptionIds: ['elm'] }] } }])
  cleanup(); await openQuiz()
  expect(await screen.findByText('Your answers are queued on this device.')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Send for the team' })).toBeNull()
})

it('tells a stale editor when its changed final differs from the one already frozen on this device', async () => {
  fixture()
  const platform = await memoryPlatform(), user = userEvent.setup()
  const slot = { runId: playerView.runId, revisionId: playerView.revisionId, expectedSlotVersion: 1 }
  await platform.cache.save(quizDraftKey(scope, slot), 0, { id: 'shared', position: 2, picks: { first: ['oak'], second: ['elm'] } })
  await renderPlayer(<BaseScreen />, { ...options, platform })
  const submit = await screen.findByRole('button', { name: 'Send for the team' })
  await platform.queue.insert({ type: 'submission', submissionKind: 'base_quiz', ...scope, challengeId: 'host', id: 'shared', state: 'pending', attempts: 0, nextAttemptAt: 0, createdAt: '',
    quizAttempt: { ...slot, answers: [{ questionId: 'first', selectedOptionIds: ['elm'] }, { questionId: 'second', selectedOptionIds: ['elm'] }] } })
  await user.click(submit)
  expect(await screen.findByText(/Your changes were not sent/)).toBeVisible()
  expect(screen.queryByText('Your answers are queued on this device.')).toBeNull()
  expect(await platform.queue.list()).toHaveLength(1)
})

it.each([['exhausted', 'Your team did not pass.'], ['passed', 'Your team passed.'], ['rescued', 'The organizer marked this base complete for your team.']] as const)('shows %s from the team projection without editable options', async (state, message) => {
  fixture({ ...playerView, team: { state, attemptsRemaining: 0, slotVersion: 2 } })
  await renderPlayer(<BaseScreen />, options)
  expect(await screen.findByText(message)).toBeVisible()
  expect(screen.queryByRole('radio')).toBeNull()
  if (state === 'exhausted') expect(screen.getByText(/No attempts left/)).toBeVisible()
})

it('never requests a hidden base’s quiz on a provisional check-in', async () => {
  const read = fixture(playerView, true)
  await renderPlayer(<BaseScreen />, { ...options, pending: [{ id: 'local', type: 'check_in', gameId: 'g1', baseId: 'b1', state: 'pending', attempts: 1, nextAttemptAt: Date.now() + 60_000, createdAt: '', proof: { type: 'nfc', token: 'tag' } }] })
  await screen.findByText('Something is here. Keep going to unlock it.')
  expect(read).not.toHaveBeenCalled()
  expect(screen.queryByText('Which trail?')).toBeNull()
})

it('offers a download for an authorized base without a cached quiz, not an empty editor', async () => {
  fixture(); server.use(http.get(url, () => HttpResponse.error()))
  await renderPlayer(<BaseScreen />, options)
  expect(await screen.findByText(/Connect to download the quiz/)).toBeVisible()
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('never inherits picks after switching players, quiz revisions or game runs on the same phone', async () => {
  const platform = await memoryPlatform(), user = userEvent.setup()
  for (const [playerId, runId, revisionId] of [['p1', 'run', 'revision'], ['new-player', 'run', 'revision'], ['p1', 'new-run', 'revision'], ['p1', 'run', 'new-revision']]) {
    const view = { ...playerView, runId, revisionId }
    fixture(view)
    server.use(http.get('/api/player/games/g1/data', () => HttpResponse.json({ bases: [{ id: 'b1', fixedChallengeId: 'host' }], challenges: [{ id: 'host', title: 'Trail quiz', quizRef: { ...quiz, revisionId } }], assignments: [], progress: [] })))
    await platform.tokens.save({ ...playerAuth, playerId })
    await renderPlayer(<BaseScreen />, { ...options, platform })
    expect(await screen.findByRole('radio', { name: 'Oak' })).not.toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Oak' }))
    await screen.findByText('Draft saved on this device')
    cleanup()
  }
})

it.each([['QUIZ_RUN_STALE', /earlier game/], ['QUIZ_REVISION_STALE', /previous version/], ['QUIZ_CLOSED', /closed/i]] as const)('leaves a refused %s answer read-only for review or discard', async (code, message) => {
  fixture()
  const platform = await memoryPlatform()
  await platform.queue.insert({ type: 'submission', submissionKind: 'base_quiz', ...scope, challengeId: 'host', id: 'final', state: 'failed', attempts: 1, nextAttemptAt: 0, createdAt: '', lastErrorCode: code,
    quizAttempt: { runId: 'run', revisionId: 'revision', expectedSlotVersion: 1, answers: [{ questionId: 'first', selectedOptionIds: ['oak'] }] } })
  await renderPlayer(<BaseScreen />, { ...options, platform })
  const quizCard = within(await screen.findByTestId('player-base-quiz'))
  expect(quizCard.getByRole('status')).toHaveTextContent(message)
  await userEvent.click(quizCard.getByText('Review answers'))
  expect(quizCard.getByText('Oak')).toBeVisible()
  expect(quizCard.queryByRole('radio')).toBeNull()
  expect(screen.getByRole('button', { name: 'Discard' })).toBeVisible()
})

it('does not offer a cached form after authorization is refused', async () => {
  fixture(); server.use(http.get(url, () => HttpResponse.json({}, { status: 403 })))
  await renderPlayer(<BaseScreen />, options)
  expect(await screen.findByText(/Your session cannot access this quiz/)).toBeVisible()
  expect(screen.queryByRole('radio')).toBeNull()
})

it('keeps the authorized result and warns when offline caching fails', async () => {
  fixture({ ...playerView, team: { state: 'rescued', attemptsRemaining: 0, slotVersion: 2 } })
  const platform = await memoryPlatform()
  vi.spyOn(platform.cache, 'save').mockRejectedValue(new Error('Quota exceeded'))
  await renderPlayer(<BaseScreen />, { ...options, platform })
  expect(await screen.findByText('The organizer marked this base complete for your team.')).toBeVisible()
  expect(screen.getByText(/could not be saved for offline use/)).toBeVisible()
})

it.each([true, false])('keeps historical finals read-only and never borrows current option labels (cached: %s)', async cached => {
  fixture()
  const platform = await memoryPlatform()
  const old = { ...playerView, runId: 'old-run', revisionId: 'old-revision', questions: [{ ...question, options: [{ id: 'oak', text: 'Old oak label' }] }] }
  if (cached) await platform.cache.save(quizProjectionKey(scope, old.revisionId, old.runId), 1, old)
  await platform.queue.insert({ type: 'submission', submissionKind: 'base_quiz', ...scope, challengeId: 'host', id: 'old-final', state: 'failed', attempts: 1, nextAttemptAt: 0, createdAt: '', lastErrorCode: 'QUIZ_REVISION_STALE',
    quizAttempt: { runId: old.runId, revisionId: old.revisionId, expectedSlotVersion: 1, answers: [{ questionId: 'first', selectedOptionIds: ['oak'] }] } })
  await renderPlayer(<BaseScreen />, { ...options, platform })
  expect(await screen.findByRole('radio', { name: 'Oak' })).not.toBeChecked()
  const summary = screen.getByText('Review answers', { exact: true })
  await userEvent.click(summary)
  const history = within(summary.closest('details')!)
  expect(await history.findByText(cached ? 'Old oak label' : /no longer available on this device/)).toBeVisible()
  expect(history.queryByText('Oak')).toBeNull()
})

it('requires configured native presence only at final submission and preserves a refused scan’s draft', async () => {
  fixture()
  server.use(http.get('/api/player/games/g1/data', () => HttpResponse.json({ bases: [{ id: 'b1', fixedChallengeId: 'host' }], challenges: [{ id: 'host', title: 'Trail quiz', quizRef: quiz, requirePresenceToSubmit: true }], assignments: [], progress: [] })))
  const native = vi.spyOn(await import('@/platform'), 'isNative').mockReturnValue(true)
  const scan = vi.spyOn(await import('@/platform/nfc'), 'scanTag').mockResolvedValue({ tag: { baseId: 'wrong', token: 'tag' }, raw: { id: null, url: null, records: [] } })
  try {
    const { services } = await renderPlayer(<BaseScreen />, options), user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: 'Oak' })); await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(screen.getByRole('checkbox', { name: 'Elm' })); await user.click(screen.getByRole('button', { name: 'Review answers' }))
    expect(scan).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Send for the team' }))
    expect(scan).toHaveBeenCalledTimes(1)
    expect(await services.queue.list()).toEqual([])
    expect(screen.getByText('2 of 2 questions answered')).toBeVisible()
  } finally { scan.mockRestore(); native.mockRestore() }
})

it('isolates cache and drafts by identity, run, revision and slot, and revokes offline access on refusal', async () => {
  const { cache } = await memoryPlatform()
  const offline = () => Promise.reject(ApiError.network(null))
  await readPlayerQuiz(cache, scope, quiz, async () => playerView, 'proof:same-visit')
  expect(await readPlayerQuiz(cache, scope, quiz, offline, 'proof:same-visit')).toEqual(playerView)
  await expect(readPlayerQuiz(cache, scope, quiz, offline)).rejects.toMatchObject({ status: 0 })
  await expect(readPlayerQuiz(cache, scope, quiz, offline, 'new-visit')).rejects.toMatchObject({ status: 0 })
  for (const changed of [{ playerId: 'bob' }, { teamId: 'other' }, { gameId: 'new' }, { baseId: 'unseen' }]) {
    await expect(readPlayerQuiz(cache, { ...scope, ...changed }, quiz, offline, 'proof:same-visit')).rejects.toMatchObject({ status: 0 })
  }
  const slot = { ...playerView, expectedSlotVersion: 1 }, key = quizDraftKey(scope, slot)
  for (const change of [{ runId: 'next' }, { revisionId: 'revised' }, { expectedSlotVersion: 3 }]) expect(quizDraftKey(scope, { ...slot, ...change })).not.toBe(key)
  await expect(readPlayerQuiz(cache, scope, quiz, () => Promise.reject(new ApiError({ status: 403, message: 'Denied' })), 'proof:same-visit')).rejects.toMatchObject({ status: 403 })
  await expect(readPlayerQuiz(cache, scope, quiz, offline, 'proof:same-visit')).rejects.toMatchObject({ status: 0 })
})

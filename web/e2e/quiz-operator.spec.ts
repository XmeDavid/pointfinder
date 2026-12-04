import { expect, test, type Page } from '@playwright/test'
import type { QuizAction, QuizAttempt, QuizAudit, QuizConfig, QuizDefinition, QuizStatus } from '@pointfinder/api'
import { chooseSection } from './drawerSections'

const game = { id: 'g', name: 'Woodland trail', status: 'setup', createdBy: 'u', operatorIds: ['u'], uniformAssignment: true, tileSource: 'osm', unlockTrigger: 'CHECK_IN' }
const base = { id: 'b', gameId: 'g', name: 'Oak clearing', description: '', lat: 40, lng: -8, nfcLinked: true, nfcToken: 'tag', hidden: false, fixedChallengeId: 'c', checkInMethod: 'NFC', tagIds: [] }
const host = { id: 'c', gameId: 'g', title: 'Woodland quiz', description: '', content: '', completionContent: '', answerType: 'text', autoValidate: false, points: 40, tagIds: [], unlocksBaseIds: [] }

async function fixture(page: Page) {
  const state = { game: { ...game }, definition: null as QuizDefinition | null, attempts: [] as QuizAttempt[], actions: [] as QuizAudit[],
    row: { teamId: 't', runId: 'run', slotVersion: 2, state: 'failed', attemptsUsed: 1, attemptsRemaining: 0, completionSubmissionId: null, duplicateCount: 1, lastReceivedAt: '2026-12-02T15:20:00Z' } as QuizStatus }
  const user = { id: 'u', name: 'Rita', email: 'operator@example.test', role: 'operator', createdAt: '2026-01-01' }
  const token = `header.${Buffer.from(JSON.stringify({ sub: 'u', exp: 4102444800 })).toString('base64url')}.signature`
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({ json: { version: 8, sources: {}, layers: [] } }))
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    const method = route.request().method()
    const json = (value: unknown) => route.fulfill({ json: value })
    if (path.startsWith('/api/auth/') || path.endsWith('/organizer-session')) return json({ accessToken: token, refreshToken: 'fixture', user })
    if (path === '/api/users/me') return json(user)
    if (path === '/api/account/me') return json({ user, participations: [] })
    if (path.endsWith('/me/tutorials')) return json([{ scenarioId: 'first-game', status: 'skipped' }])
    if (path === '/api/workspaces') return json({ personal: { tier: 'free', status: 'active', activeGames: 1 }, organizations: [] })
    if (path.startsWith('/api/quota/')) return json({ limits: { maxActiveGames: 10 }, usage: { currentActiveGames: 1 } })
    if (path === '/api/games') return json([state.game])
    if (path === '/api/games/g') return json(state.game)
    if (path.endsWith('/quizzes/capabilities')) return json({ authoringEnabled: true })
    if (path.endsWith('/readiness')) return json({ totalRules: 20, issues: [] })
    if (path.endsWith('/team-variables/completeness')) return json({ complete: true, errors: [] })
    if (path.endsWith('/team-variables')) return json({ variables: [] })
    if (path.endsWith('/status')) {
      expect(state.definition).not.toBeNull()
      state.game.status = 'live'
      state.attempts = ['Alpha', 'Beta'].map((actorName, index) => ({ attemptId: actorName, actorName, revisionId: 'r1', slotVersionUsed: 1, receivedAt: state.row.lastReceivedAt!, earnedMarks: index * 3, maxMarks: 3, counted: index === 0, receivedAsDuplicate: index === 1, passed: index === 1, effectivePass: index === 1,
        questions: state.definition!.questions.map(question => ({ questionId: question.id, selectedOptionIds: [question.options[index === 0 ? 1 : 0].id!], earnedMarks: index * question.weight })) }))
      return json(state.game)
    }
    if (path.endsWith('/bases/b/quiz') && method === 'PUT') {
      expect(route.request().headers()['if-none-match']).toBe('*')
      const config: QuizConfig = route.request().postDataJSON()
      state.definition = { ...config, quizId: 'quiz', revisionId: 'r1', baseId: 'b', questions: config.questions.map(question => ({ ...question, options: question.options.map((option, index) => ({ ...option, id: `${question.id}-${index}` })) })) }
      return json(state.definition)
    }
    if (path.endsWith('/bases/b/quiz')) return state.definition ? json(state.definition) : route.fulfill({ status: 404, json: {} })
    if (path.endsWith('/quiz/teams')) return json({ items: [state.row], nextCursor: null })
    if (path.endsWith('/quiz/attempts')) return json({ definition: state.definition, items: state.attempts, actions: state.actions, nextCursor: null })
    if (path.includes('/teams/t/bases/b/') && method === 'POST') {
      const body: QuizAction & { expectedQuizSlotVersion?: number; quizRunId?: string } = route.request().postDataJSON()
      const action = path.split('/').pop()!
      const kind = (action === 'mark-completed' ? 'rescue' : action === 'retry-grants' ? 'retry' : action) as QuizAudit['kind']
      expect(body.expectedSlotVersion ?? body.expectedQuizSlotVersion).toBe(state.row.slotVersion)
      expect(body.runId ?? body.quizRunId).toBe('run'); expect(body.reason.trim()).not.toBe('')
      const attempt = state.attempts.find(item => path.includes(`/attempts/${item.attemptId}/`))
      if (kind === 'swap') state.attempts.forEach(item => { item.counted = item === attempt })
      if (kind === 'pass' || kind === 'fail') attempt!.effectivePass = kind === 'pass'
      const passed = state.attempts.some(item => item.counted && item.effectivePass)
      if (kind === 'retry') state.row.attemptsRemaining++
      state.row.state = kind === 'rescue' ? 'rescued' : passed ? 'passed' : state.row.attemptsRemaining ? 'retry_granted' : 'failed'
      state.row.completionSubmissionId = passed || kind === 'rescue' ? 'award' : null
      state.row.slotVersion++
      state.actions.unshift({ actionId: `decision-${state.row.slotVersion}`, attemptId: attempt?.attemptId ?? null, actorName: user.name, kind, createdAt: '2026-12-02T15:30:00Z', reason: body.reason })
      return json({ actionId: state.actions[0].actionId, slotVersion: state.row.slotVersion })
    }
    if (path.endsWith('/teams')) return json([{ id: 't', gameId: 'g', name: 'Falcons', color: '#225555', playerCount: 2 }])
    if (path.endsWith('/bases')) return json([base])
    if (path.endsWith('/challenges')) return json([{ ...host, ...(state.definition ? { quizRef: { quizId: 'quiz', revisionId: 'r1' } } : {}) }])
    if (path.endsWith('/assignments')) return json([{ id: 'a', baseId: 'b', challengeId: 'c', teamId: null }])
    if (path.endsWith('/dashboard')) return json({ pendingSubmissions: 0, totalTeams: 1 })
    return json([])
  })
  return state
}

async function openBaseEditor(page: Page) {
  await page.goto('/login'); await page.getByTestId('login-email').fill('operator@example.test'); await page.getByTestId('login-password').fill('fixture-password'); await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/dashboard$/); await page.goto('/game/g')
  await expect(page.locator('[data-testid="open-content-panel"]:visible, [data-testid="drawer-tabs"]:visible').first()).toBeVisible()
  if (await page.getByTestId('open-content-panel').isVisible()) await page.getByTestId('open-content-panel').click()
  await chooseSection(page, 'bases'); await page.getByTestId('base-item-b').click()
}

test('authors a quiz, launches and reviews two server receipts with audited decisions', async ({ page }, info) => {
  test.skip(info.project.name !== 'browser')
  const state = await fixture(page)
  await openBaseEditor(page)
  await page.getByRole('button', { name: 'Add scored quiz' }).click()
  const save = page.getByRole('button', { name: 'Save quiz' }); await expect(save).toBeDisabled()
  for (const [index, text] of ['Which tree grows here?', 'Which bird nests in its branches?'].entries()) {
    const question = page.getByTestId('quiz-question').nth(index)
    await question.getByRole('textbox', { name: 'Question text' }).fill(text)
    await question.getByTestId('choice-option-text-0').fill(index ? 'Robin' : 'Oak'); await question.getByTestId('choice-option-text-1').fill(index ? 'Wren' : 'Elm')
  }
  await page.getByLabel('Question marks').first().fill('2'); await page.getByLabel('Minimum marks to pass').fill('3')
  await expect(page.getByText('Game points on pass: 40')).toBeVisible(); await save.click(); await expect(page.getByText('Server revision: r1')).toBeVisible()
  await page.getByText('Server revision: r1').scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath('quiz-setup.png'), animations: 'disabled' })
  await page.getByTestId('drawer-close').click()
  await page.getByTestId('go-live-btn').click(); await expect(page.getByTestId('stat-pending')).toHaveText('0')
  const openReview = async (language = 'en') => {
    await page.locator('[data-testid="mode-review"]:visible').first().click()
    await page.getByLabel(language === 'de' ? 'Eingegangene Quizversuche' : 'Quiz receipts').selectOption('b')
    await page.getByRole('button', { name: 'Falcons' }).click()
  }
  await openReview(); const attempts = page.getByTestId('quiz-attempt'); await expect(attempts).toHaveCount(2)
  await expect(attempts.nth(1)).toContainText('Received as duplicate'); await attempts.first().getByText('Answers and grading key').click(); await expect(attempts.first().getByTestId('choice-review').first()).toBeVisible()
  const screenshot = async (name: string) => page.screenshot({ path: info.outputPath(`quiz-${name}.png`), animations: 'disabled' })
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(value => { localStorage.setItem('pointfinder-theme', value); window.dispatchEvent(new StorageEvent('storage', { key: 'pointfinder-theme', newValue: value })) }, theme)
    await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(theme === 'dark'); await screenshot(theme)
  }
  async function decide(label: string, reason: string, index?: number) {
    await (index === undefined ? page : attempts.nth(index)).getByRole('button', { name: label, exact: true }).click()
    const dialog = page.getByRole('dialog'); await expect(dialog.getByText('Confirm action')).toBeDisabled(); await dialog.getByRole('textbox').fill(reason); await dialog.getByText('Confirm action').click()
    await expect(dialog).toHaveCount(0); await expect(page.getByText(reason, { exact: true })).toBeVisible()
  }
  await decide('Grant one more attempt', 'Reader stopped responding'); await decide('Override to pass', 'Field judge verified the first answer', 0)
  await decide('Use this attempt instead', 'Count the verified second receipt', 1); await expect(attempts.nth(1)).toContainText('Counted attempt')
  await decide('Override to fail', 'Corrected the field record', 1); await decide('Mark complete', 'Team finished with the marshal')
  expect(state.row.state).toBe('rescued'); expect(state.actions.map(action => action.kind)).toEqual(['rescue', 'fail', 'swap', 'pass', 'retry'])
  await page.evaluate(() => localStorage.setItem('pointfinder-lang', 'de')); await page.reload(); await expect(page.locator('html')).toHaveAttribute('lang', 'de'); await openReview('de')
  await expect(attempts.nth(1)).toContainText('Als weiterer Versuch'); await screenshot('de-dark')
})

test('keeps German quiz authoring readable at phone width in both themes', async ({ page }, info) => {
  test.skip(info.project.name !== 'browser')
  const state = await fixture(page)
  state.definition = { quizId: 'quiz', revisionId: 'r1', baseId: 'b', challengeId: 'c', minPassMarks: 3,
    questions: ['Welche Baumart wächst an der Wegkreuzung?', 'Welche Vogelart nistet in den Baumkronen?'].map((promptHtml, index) => ({ id: `q${index}`, kind: 'single_choice', promptHtml, weight: 2,
      options: [{ id: 'a', text: index ? 'Singdrossel' : 'Stieleiche', correct: true }, { id: 'b', text: index ? 'Wasseramsel' : 'Sommerlinde', correct: false }] })) }
  await page.addInitScript(() => localStorage.setItem('pointfinder-lang', 'de'))
  await openBaseEditor(page); await page.getByRole('button', { name: 'Quiz ansehen' }).click()
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate(value => { localStorage.setItem('pointfinder-theme', value); window.dispatchEvent(new StorageEvent('storage', { key: 'pointfinder-theme', newValue: value })) }, theme)
    await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(theme === 'dark')
    const prompt = page.getByRole('textbox', { name: 'Fragetext' }).first(); await prompt.scrollIntoViewIfNeeded(); await expect(prompt).toContainText('Wegkreuzung')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    await page.screenshot({ path: info.outputPath(`quiz-setup-de-${theme}.png`), animations: 'disabled' })
  }
})

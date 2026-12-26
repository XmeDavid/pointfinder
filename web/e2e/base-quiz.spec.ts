import { expect, test, type Page } from '@playwright/test'
import type { QuizFinalize, QuizPlayerView, QuizReceipt } from '@pointfinder/api'

test('two phones retain an offline finalization and converge on the counted team result', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'browser', 'Exercises the installed browser offline shell')
  test.setTimeout(110_000)
  const settings = { baseURL, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' as const }
  const alice = await browser.newContext(settings), bob = await browser.newContext(settings)
  const quizRef = { quizId: 'quiz', revisionId: 'revision' }
  const challenge = { id: 'host', title: 'Woodland trail quiz', answerType: 'text', quizRef }
  const questions: QuizPlayerView['questions'] = [
    { id: 'tree', promptHtml: '<p>Which tree grows beside the old bridge?</p>', kind: 'single_choice', options: [{ id: 'oak', text: 'Oak' }, { id: 'elm', text: 'Elm' }] },
    { id: 'trail', promptHtml: '<p>Which trail markers did you pass?</p>', kind: 'multiple_choice', options: [{ id: 'leaf', text: 'Leaf' }, { id: 'sun', text: 'Sun' }] },
  ]
  let teamState: QuizPlayerView['team']['state'] = 'available', aliceOffline = false
  let offlineFinals = 0
  const attempts = new Map<string, { actor: string; body: QuizFinalize; receipt: QuizReceipt }>()
  async function photos(page: Page, state: string) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(colorScheme === 'dark')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await page.screenshot({ path: info.outputPath(`${state}-${colorScheme}.png`), fullPage: true })
    }
  }
  try {
    for (const [context, actor] of [[alice, 'Alice'], [bob, 'Bob']] as const) {
      await context.addInitScript(name => localStorage.setItem('pf.auth', JSON.stringify({ kind: 'player', token: `header.${btoa(JSON.stringify({ teamId: 't' }))}.${name}`, playerId: name, teamId: 't', gameId: 'g', gameStatus: 'live', displayName: name, teamName: 'Owls', gameName: 'Forest game' })), actor)
      await context.route('**/api/**', async route => {
        const path = new URL(route.request().url()).pathname
        if (actor === 'Alice' && aliceOffline) {
          if (path.endsWith('/quiz/attempts')) offlineFinals++
          return route.abort('internetdisconnected')
        }
        const progress = [{ baseId: 'b', challengeId: 'host', challengeTitle: challenge.title, lat: 40, lng: -8, nfcLinked: true, checkedInAt: '2026-12-02T12:00:00Z', status: teamState === 'passed' ? 'completed' : 'checked_in' }]
        if (path.endsWith('/data')) return route.fulfill({ json: { gameStatus: 'live', bases: [{ id: 'b', fixedChallengeId: 'host', hidden: false }], challenges: [challenge], assignments: [], progress } })
        if (path.endsWith('/snapshot')) return route.fulfill({ json: { game: { id: 'g', status: 'live' }, team: { id: 't' }, stateVersion: 1 + attempts.size, serverTime: '2026-12-02T12:00:00Z', progress, submissions: [], uploadSessions: [] } })
        if (path.endsWith('/bases/b/quiz')) return route.fulfill({ json: { ...quizRef, challengeId: 'host', baseId: 'b', runId: 'run', questions, team: { slotVersion: teamState === 'available' ? 1 : 2, state: teamState, attemptsRemaining: teamState === 'available' ? 1 : 0 } } satisfies QuizPlayerView })
        if (path.endsWith('/quiz/attempts')) {
          const body = route.request().postDataJSON() as QuizFinalize
          const prior = attempts.get(body.idempotencyKey)
          if (prior) return route.fulfill({ json: prior.receipt })
          const duplicate = attempts.size > 0
          const receipt: QuizReceipt = { runId: body.runId, revisionId: body.revisionId, baseId: 'b', slotVersionUsed: body.expectedSlotVersion, attemptId: `attempt-${actor}`, duplicate, outcome: duplicate ? 'duplicate' : 'passed', completionSubmissionId: duplicate ? null : 'award' }
          attempts.set(body.idempotencyKey, { actor, body, receipt }); teamState = 'passed'
          return route.fulfill({ status: 201, json: receipt })
        }
        return route.fulfill({ json: route.request().method() === 'GET' ? [] : {} })
      })
    }
    const first = await alice.newPage(), second = await bob.newPage()
    const network = await alice.newCDPSession(first)
    async function setAliceOffline(offline: boolean) {
      aliceOffline = offline
      await alice.setOffline(offline)
      await network.send('Network.overrideNetworkState', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
      await expect.poll(() => first.evaluate(() => navigator.onLine)).toBe(!offline)
    }
    async function reloadOffline() {
      await first.reload({ waitUntil: 'commit' })
      await setAliceOffline(true)
    }
    await first.goto('/base/b'); await second.goto('/base/b')
    await expect(first.getByRole('radio', { name: 'Elm' })).toBeVisible()
    await first.waitForFunction(() => !!navigator.serviceWorker.controller)
    await setAliceOffline(true)
    await first.getByRole('radio', { name: 'Elm' }).check()
    await expect(first.getByText('Draft saved on this device')).toBeVisible()
    await photos(first, 'question')
    await first.getByRole('button', { name: 'Next' }).click()
    await first.getByRole('checkbox', { name: 'Leaf' }).check()
    await expect(first.getByRole('button', { name: 'Review answers' })).toBeEnabled()
    await reloadOffline()
    await expect(first.getByRole('checkbox', { name: 'Leaf' })).toBeChecked()
    await first.getByRole('button', { name: 'Review answers' }).click()
    await photos(first, 'review')
    await first.getByRole('button', { name: 'Send for the team' }).click()
    await expect(first.getByText('Your answers are queued on this device.')).toBeVisible()
    await reloadOffline(); await expect(first.getByText('Your answers are queued on this device.')).toBeVisible()
    await photos(first, 'queued'); expect(attempts.size).toBe(0)
    expect(offlineFinals).toBe(0)

    await second.getByRole('radio', { name: 'Oak' }).check()
    await second.getByRole('button', { name: 'Next' }).click()
    await second.getByRole('checkbox', { name: 'Sun' }).check()
    await second.getByRole('button', { name: 'Review answers' }).click()
    await second.getByRole('button', { name: 'Send for the team' }).click()
    await expect(second.getByText('Your team passed.')).toBeVisible()
    await photos(second, 'passed')
    await setAliceOffline(false)
    await expect(first.getByText(/Your answers were kept for the organizer/)).toBeVisible({ timeout: 40_000 })
    await first.reload()
    await expect(first.getByText('Your team passed.')).toBeVisible()
    await expect(first.getByText(/Your answers were kept for the organizer/)).toBeVisible()
    await expect(second.getByText('Your team passed.')).toBeVisible()
    await photos(first, 'duplicate')
    expect([...attempts.values()].map(({ actor, body, receipt }) => [actor, receipt.outcome, body.expectedSlotVersion, body.answers.map(answer => answer.selectedOptionIds)])).toEqual([
      ['Bob', 'passed', 1, [['oak'], ['sun']]], ['Alice', 'duplicate', 1, [['elm'], ['leaf']]],
    ])
    teamState = 'exhausted'; await second.reload(); await expect(second.getByText('Your team did not pass.')).toBeVisible(); await photos(second, 'exhausted')
    teamState = 'rescued'; await second.reload(); await expect(second.getByText(/organizer marked this base complete/)).toBeVisible(); await photos(second, 'rescued')
  } finally { await Promise.all([alice.close(), bob.close()]) }
})

test('German question and a rejected frozen review both wrap on a 320px phone', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'browser', 'Browser layout check')
  const progress = [{ baseId: 'b', status: 'checked_in', checkedInAt: '2026-12-04T10:00:00Z', challengeId: 'host', challengeTitle: 'Waldquiz', lat: 42, lng: 8, nfcLinked: true }]
  const quizRef = { quizId: 'quiz', revisionId: 'rev' }
  const prompt = 'Orientierungspunktkennzeichnungsvereinbarung?'
  const option = 'Waldwegkennzeichnungsvereinbarung'
  await context.addInitScript(() => {
    localStorage.setItem('pointfinder-lang', 'de')
    localStorage.setItem('pf.auth', JSON.stringify({ kind: 'player', displayName: 'Alice', playerId: 'a', teamId: 't', gameId: 'g', gameName: 'Wald', gameStatus: 'live', teamName: 'Team', token: `h.${btoa('{"teamId":"t"}')}.fixture` }))
  })
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/data')) return route.fulfill({ json: { gameStatus: 'live', bases: [{ id: 'b', fixedChallengeId: 'host', hidden: false }], challenges: [{ id: 'host', title: 'Waldquiz', quizRef }], assignments: [], progress } })
    if (path.endsWith('/snapshot')) return route.fulfill({ json: { game: { id: 'g', status: 'live' }, team: { id: 't' }, stateVersion: 1, serverTime: progress[0].checkedInAt, progress, submissions: [], uploadSessions: [] } })
    if (path.endsWith('/bases/b/quiz')) return route.fulfill({ json: { ...quizRef, runId: 'run', baseId: 'b', challengeId: 'host', team: { state: 'available', attemptsRemaining: 1, slotVersion: 1 }, questions: [{ id: 'q', kind: 'single_choice', promptHtml: `<p>${prompt}</p>`, options: [{ id: 'x', text: option }, { id: 'y', text: 'Nein' }] }] } })
    if (path.endsWith('/quiz/attempts')) return route.fulfill({ status: 409, json: { code: 'QUIZ_REVISION_STALE', message: 'Stale' } })
    return route.fulfill({ json: [] })
  })
  await page.setViewportSize({ width: 320, height: 660 })
  async function checkWidths(page: Page, state: string) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(colorScheme === 'dark')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
      await page.screenshot({ path: info.outputPath(`${state}-${colorScheme}-de-320.png`), fullPage: true })
    }
  }
  await page.goto('/base/b')
  await expect(page.getByRole('heading', { name: 'Frage 1 von 1' })).toBeVisible()
  await checkWidths(page, 'question')
  await page.getByRole('radio', { name: option }).check()
  await page.getByRole('button', { name: 'Antworten prüfen' }).click()
  await checkWidths(page, 'review')
  await page.getByRole('button', { name: 'Für das Team senden' }).click()
  await page.locator('summary').filter({ hasText: 'Antworten prüfen' }).click()
  await expect(page.getByText(option, { exact: true })).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Für das Team senden' })).toHaveCount(0)
  await checkWidths(page, 'refused-review')
})

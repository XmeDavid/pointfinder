import { expect, test, type Page, type Route } from '@playwright/test'

const player = { kind: 'player', token: 'header.eyJ0ZWFtSWQiOiJ0In0.signature', playerId: 'p', teamId: 't', gameId: 'g', displayName: 'Scout', teamName: 'Falcons', teamColor: '#22c55e', gameName: 'Forest game', gameStatus: 'live' }
const snapshot = { stateVersion: 1, serverTime: '2026-09-05T00:00:00Z', game: { id: 'g', name: 'Forest game', status: 'live' }, team: { id: 't', name: 'Falcons' }, progress: [{ baseId: 'b', status: 'checked_in', challengeTitle: 'Oak tree', lat: 40, lng: -8, nfcLinked: true }], submissions: [], uploadSessions: [] }
const data = { bases: [{ id: 'b', name: 'Oak tree', lat: 40, lng: -8, nfcLinked: true, fixedChallengeId: 'c' }], challenges: [{ id: 'c', title: 'Find the clue', description: 'Look near the roots', answerType: 'text', content: '<div data-type="file-embed" data-resource-name="Clue.pdf" data-resource-url="https://files.example.test/clue.pdf">Clue.pdf</div>', completionContent: '' }], assignments: [], progress: [] }

function playerResponse(route: Route, gameData = data, gameSnapshot = snapshot) {
  const path = new URL(route.request().url()).pathname
  if (route.request().method() !== 'GET') return route.fulfill({ json: {} })
  if (path === '/api/player/games/g/data') return route.fulfill({ json: gameData })
  if (path === '/api/games/g/snapshot') return route.fulfill({ json: gameSnapshot })
  return route.fulfill({ json: path.endsWith('/unseen-count') ? { count: 0 } : [] })
}

for (const [language, guidance] of Object.entries({ en: 'Close other PointFinder tabs', pt: 'Feche os outros separadores do PointFinder', de: 'Schließe die anderen PointFinder-Tabs' })) {
  test(`blocked offline upgrade explains how to recover in ${language}`, async ({ context, page }, info) => {
    test.skip(info.project.name !== 'browser', 'Only browser storage uses IndexedDB.')
    await context.route('**/old-tab.html', route => route.fulfill({ contentType: 'text/html', body: '<p>Previous version</p>' }))
    await page.goto('/old-tab.html')
    await page.evaluate(language => new Promise<void>((resolve, reject) => {
      localStorage.setItem('pointfinder-lang', language)
      const request = indexedDB.open('pointfinder', 2)
      request.onupgradeneeded = () => { for (const name of ['queue', 'snapshots', 'settings', 'media']) request.result.createObjectStore(name) }
      request.onsuccess = () => { request.result.onversionchange = () => {}; resolve() }
      request.onerror = () => reject(request.error)
    }), language)
    const app = await context.newPage()
    await app.goto('/join')
    const alert = app.getByRole('alert')
    await expect(alert).toContainText(guidance)
    await app.screenshot({ path: info.outputPath('upgrade-guidance.png') })
    await alert.getByRole('button').click()
    await expect(alert.getByRole('button')).toBeDisabled()
    await expect(alert.getByRole('button')).toHaveAttribute('aria-busy', 'true')
    await expect(alert).toContainText(guidance)
    await page.close()
    await expect(app.locator('form input').first()).toBeVisible()
    await app.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
  })
}

const signInConfig = (page: Page, enabled: boolean) => page.route('**/api/auth/oidc/config', (route) => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { enabled, passwordLogin: !enabled, accountUrl: enabled ? 'https://auth.example.test/' : null } }))

test('with the login service an organizer goes straight there, once, and a player gets a button', async ({ page }, info) => {
  test.skip(info.project.name === 'native-shell', 'The installed app opens the system browser')
  await signInConfig(page, true)
  const starts: string[] = []
  await page.route('**/api/auth/oidc/start?*', (route) => { starts.push(route.request().url()); return route.fulfill({ contentType: 'text/html', body: '<h1>Login service</h1>' }) })
  await page.goto('/login?next=/game/g')
  await expect(page.getByRole('heading', { name: 'Login service' })).toBeVisible()
  expect(Object.fromEntries(new URL(starts[0]).searchParams)).toMatchObject({ intent: 'login', next: '/game/g', locale: 'en' })
  await page.goto('/login')
  await expect(page.getByTestId('sso-continue')).toBeVisible()
  expect(starts).toHaveLength(1)
  await page.goto('/join/account')
  await expect(page.getByTestId('account-sso-continue')).toBeVisible()
  await expect(page.locator('input[type=password]')).toHaveCount(0)
})

test('both targets expose the same operator login and player join screens', async ({ page }, info) => {
  await signInConfig(page, false)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  if (info.project.name === 'native-shell') await expect(page.getByRole('link', { name: 'Join a game', exact: true })).toBeVisible()
  else await expect(page).toHaveTitle('PointFinder')
  await page.goto('/login')
  await expect(page.getByTestId('login-email')).toBeVisible()
  await expect(page.getByTestId('login-password')).toBeVisible()
  await page.goto('/join?code=FOREST')
  await expect(page.getByRole('heading', { name: 'Join your team' })).toBeVisible()
  await expect(page.getByLabel('Team code')).toHaveValue('FOREST')
  await page.screenshot({ path: `test-results/${info.project.name}-join-light.png`, fullPage: true })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeDisabled()
  await page.screenshot({ path: `test-results/${info.project.name}-join.png`, fullPage: true })
  if (info.project.name === 'browser') {
    for (const width of [390, 768, 1600]) {
      await page.setViewportSize({ width, height: 844 })
      await page.screenshot({ path: `test-results/player-join-dark-${width}.png`, fullPage: true })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
    for (const language of ['pt', 'de']) {
      await page.evaluate((lng) => localStorage.setItem('pointfinder-lang', lng), language)
      await page.setViewportSize({ width: 390, height: 844 })
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('lang', language)
      await expect(page.locator('form input').first()).toBeVisible()
      await page.screenshot({ path: `test-results/player-join-${language}.png`, fullPage: true })
    }
  }
  expect(errors).toEqual([])
})

test('player screens share the same feature and keep operator routes protected', async ({ context, page }) => {
  await context.addInitScript((auth) => localStorage.setItem('pf.auth', JSON.stringify(auth)), player)
  await page.route('**/api/**', route => playerResponse(route))
  await page.goto('/base/b')
  await expect(page.getByRole('heading', { name: 'Find the clue' })).toBeVisible()
  await expect(page.getByRole('textbox')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Clue.pdf' })).toHaveAttribute('href', 'https://files.example.test/clue.pdf')
  // A guest player may open the account home; it never asks for an operator login.
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByTestId('login-email')).toHaveCount(0)
})

test('browser player submissions survive an offline reload and sync after reconnect', async ({ context, page }, info) => {
  test.skip(info.project.name !== 'browser', 'Native persistence is SQLite and requires a device runtime.')
  let online = true
  const submissions: unknown[] = []
  await context.addInitScript((auth) => localStorage.setItem('pf.auth', JSON.stringify(auth)), player)
  await page.route('**/api/**', async (route) => {
    if (!online) return route.abort('internetdisconnected')
    if (route.request().method() === 'POST' && new URL(route.request().url()).pathname === '/api/player/games/g/submissions') {
      submissions.push(route.request().postDataJSON())
      return route.fulfill({ json: { ...route.request().postDataJSON(), id: 'submission', teamId: 't', status: 'pending', submittedAt: new Date().toISOString() } })
    }
    return playerResponse(route)
  })
  await page.goto('/base/b')
  await expect(page.getByRole('heading', { name: 'Find the clue' })).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  online = false
  await context.setOffline(true)
  await page.getByRole('textbox').fill('The oak has five branches')
  await page.getByRole('button', { name: 'Send answer', exact: true }).click()
  await expect(page.getByTestId('player-submission-status')).toHaveText('Saved offline')
  await page.reload()
  await expect(page.getByTestId('player-submission-status')).toHaveText('Saved offline')
  await page.goto('/list')
  await expect(page.getByText('1 action waiting to sync').first()).toBeVisible()
  online = true
  await context.setOffline(false)
  await expect.poll(() => submissions.length, { timeout: 40_000 }).toBe(1)
  expect(submissions[0]).toMatchObject({ answer: 'The oak has five branches', idempotencyKey: expect.any(String) })
  await expect(page.getByText('1 action waiting to sync')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('link', { name: /Oak tree/ })).toBeVisible()
  await expect(page.getByText('1 action waiting to sync')).toHaveCount(0)
  expect(submissions).toHaveLength(1)
})

test('operator login opens the shared dashboard and workspace, including the former mobile URL', async ({ page }) => {
  const user = { id: 'u', name: 'Operator', email: 'operator@example.test', role: 'operator', createdAt: '2026-01-01' }
  const token = `header.${Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64url')}.signature`
  const game = { id: 'g', name: 'Operator forest game', status: 'setup', description: '', createdAt: '2026-01-01', createdBy: 'u', operatorIds: ['u'], uniformAssignment: true, broadcastEnabled: false, broadcastCode: null, tileSource: 'osm', unlockTrigger: 'COMPLETED', startDate: null, endDate: null }
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.startsWith('/api/auth/')) return route.fulfill({ json: { accessToken: token, user } })
    if (path === '/api/users/me/tutorials') return route.fulfill({ json: [{ scenarioId: 'introduction', status: 'skipped', currentStep: null, gameId: null, startedAt: '2026-09-06T09:00:00Z', completedAt: null }] })
    if (path === '/api/workspaces') return route.fulfill({ json: { personal: { tier: 'free', status: 'active', activeGames: 1 }, organizations: [] } })
    if (path.startsWith('/api/quota/')) return route.fulfill({ json: { limits: { maxActiveGames: 10 }, usage: { currentActiveGames: 1 } } })
    if (path === '/api/games/g') return route.fulfill({ json: game })
    if (path === '/api/games') return route.fulfill({ json: [game] })
    return route.fulfill({ json: [] })
  })
  await page.goto('/login')
  await page.getByTestId('login-email').fill(user.email)
  await page.getByTestId('login-password').fill('test-password')
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.goto('/dashboard?view=organize')
  await expect(page.getByText(game.name)).toBeVisible()
  await expect(page.getByTestId('create-game-btn')).toBeVisible()
  await page.goto('/operator/games/g')
  await expect(page).toHaveURL(/\/game\/g$/)
  await expect(page.getByText(game.name)).toBeVisible()
  await expect(page.getByTestId('workspace-error')).toHaveCount(0)
})

async function openTagJoin(page: Page, baseId: string, scout: string, proof: string) {
  await page.route('**/api/**', async (route) => {
    if (route.request().url().endsWith('/auth/player/join')) return route.fulfill({ json: {
      token: player.token, player: { id: scout, displayName: scout }, team: { id: 't', name: 'Falcons', color: '#22c55e' }, game: { id: 'g', name: 'Forest game', status: 'live' },
    } })
    return playerResponse(route, { ...data, bases: [{ ...data.bases[0], id: baseId }] }, { ...snapshot, progress: [{ ...snapshot.progress[0], baseId }] })
  })
  await page.goto(`/tag/${baseId}?t=${proof}`)
  await expect(page).toHaveURL(/\/join$/)
  await page.reload()
  await page.getByLabel('Team code').fill('FOREST')
  await page.getByLabel('Your name').fill(scout)
}

test('a tag link survives joining and leads to its base', async ({ page, context }) => {
  const baseId = '00000000-0000-0000-0000-000000000001'
  const otherBase = '00000000-0000-0000-0000-000000000002'
  const otherTab = await context.newPage()
  await openTagJoin(page, baseId, 'Scout', 'tag-proof')
  await openTagJoin(otherTab, otherBase, 'Ranger', 'other-proof')
  await page.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/base/${baseId}\\?token=tag-proof$`))
  await expect(page.getByRole('heading', { name: 'Find the clue' })).toBeVisible()
  await otherTab.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(otherTab).toHaveURL(new RegExp(`/base/${otherBase}\\?token=other-proof$`))
  await expect(otherTab.getByRole('heading', { name: 'Find the clue' })).toBeVisible()
})

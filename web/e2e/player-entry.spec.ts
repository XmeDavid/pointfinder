import { expect, test } from '@playwright/test'

test('a player can join, open the logbook, and read a base', async ({ page }, info) => {
  const game = { id: 'g', name: 'Forest game', status: 'live' }
  const team = { id: 't', name: 'Falcons', color: '#22c55e' }
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/auth/player/join')) return route.fulfill({ json: {
      token: 'header.eyJ0ZWFtSWQiOiJ0In0.signature', player: { id: 'p', displayName: 'Scout' }, team, game,
    } })
    if (path.endsWith('/data')) return route.fulfill({ json: {
      bases: [{ id: 'b', name: 'Oak tree', lat: 40, lng: -8, fixedChallengeId: 'c', nfcLinked: true }],
      challenges: [{ id: 'c', title: 'Find the clue', answerType: 'text', content: '', completionContent: '' }], assignments: [], progress: [],
    } })
    if (path.endsWith('/snapshot')) return route.fulfill({ json: {
      stateVersion: 1, game, team, progress: [{ baseId: 'b', status: 'checked_in', challengeTitle: 'Oak tree', lat: 40, lng: -8, nfcLinked: true }],
      submissions: [], uploadSessions: [],
    } })
    return route.fulfill({ json: path.endsWith('/unseen-count') ? { count: 0 } : [] })
  })
  await page.goto('/join?v=1&code=FOREST')
  if (info.project.name === 'browser') {
    await expect(page.getByRole('link', { name: 'Open PointFinder' })).toHaveAttribute('href', 'https://pointfinder.pt/join?v=1&code=FOREST')
    await expect(page.getByText('FOREST', { exact: true })).toBeVisible()
    await expect(page.getByLabel('Team code')).toHaveCount(0)
    return
  }
  await page.getByLabel('Team code').fill('FOREST')
  await page.getByLabel('Your name').fill('Scout')
  await page.getByRole('button', { name: 'Join', exact: true }).click()
  await page.getByTestId('player-logbook-btn').click()
  await page.getByRole('link', { name: /Oak tree/ }).click()
  await expect(page.getByRole('heading', { name: 'Find the clue' })).toBeVisible()
})

test('an English install can cold-start in either other language offline', async ({ context, page }, info) => {
  test.skip(info.project.name !== 'browser', 'The native shell packages its assets instead of installing a service worker.')
  await page.goto('/join')
  await expect(page.getByRole('heading', { name: 'Play in the PointFinder app' })).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  for (const [language, heading] of [['pt', 'Joga na aplicação PointFinder'], ['de', 'Spiele in der PointFinder-App']]) {
    await page.evaluate((value) => localStorage.setItem('pointfinder-lang', value), language)
    await page.reload()
    await expect(page.getByRole('heading', { name: heading })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', language)
  }
})

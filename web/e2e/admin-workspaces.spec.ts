import { expect, test, type Page } from '@playwright/test'

const admin = { id: 'admin', name: 'Alex', email: 'alex@example.test', role: 'admin', createdAt: '2026-01-01' }
const token = `header.${Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64url')}.signature`
const club = { id: 'club', name: 'Coastal Scouts', slug: 'coastal', tier: 'club', status: 'active', permissions: 127, memberCount: 14, liveGames: 4, termEnd: '2027-07-31T00:00:00Z' }
const org = { ...club, createdAt: '2026-01-01', subscriptionTier: 'club', subscriptionStatus: 'active', createdByName: 'Alex', members: [], gameCount: 4, resourceStorageBytes: 1024, quotaOverrides: { max_members: 15, max_live_games: 3 } }

async function signIn(page: Page) {
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname
    if (path.startsWith('/api/auth/')) return route.fulfill({ json: { accessToken: token, user: admin } })
    if (path === '/api/workspaces') return route.fulfill({ json: { personal: { tier: 'free', status: 'active', activeGames: 1 }, organizations: [club] } })
    if (path === '/api/admin/users') return route.fulfill({ json: { content: [], totalElements: 0 } })
    if (path === '/api/admin/orgs') return route.fulfill({ json: { content: [org], totalElements: 1 } })
    if (path === '/api/admin/orgs/club') return route.fulfill({ json: org })
    if (path === '/api/quota/org/club') return route.fulfill({ json: {
      context: 'org', orgId: 'club', tier: 'club', termEnd: club.termEnd, status: 'active',
      limits: { maxMembers: 15, maxLiveGames: 3, maxActiveGames: null, maxOperatorsPerGame: null, maxPlayersPerGame: 200, maxBasesPerGame: null, maxResourceStorageBytes: 25 * 1024 ** 3, maxFileSizeBytes: 2 * 1024 ** 3, locationCheckIn: true },
      usage: { currentActiveGames: 4, currentLiveGames: 4, currentMembers: 14, currentResourceStorageBytes: 1024 },
    } })
    if (path === '/api/quota/personal') return route.fulfill({ json: { context: 'personal', usage: { currentActiveGames: 1 }, limits: { maxActiveGames: 3 } } })
    if (path === '/api/games') return route.fulfill({ json: [url.searchParams.get('orgId') === 'club' ? { id: 'rally', name: 'Club rally', status: 'live' } : { id: 'trail', name: 'My trail', status: 'setup' }] })
    if (path === '/api/explore/games') return route.fulfill({ json: { items: [], total: 0, hasMore: false } })
    return route.fulfill({ json: [] })
  })
  await page.goto('/login')
  await page.getByTestId('login-email').fill(admin.email)
  await page.getByTestId('login-password').fill('fixture-password')
  await page.getByTestId('login-submit').click()
  await expect(page).toHaveURL(/\/dashboard$/)
}

test('a platform admin can return to their games from administration', async ({ page }) => {
  await signIn(page)
  await page.goto('/admin')
  await page.getByTestId('admin-back-to-games').click()
  await expect(page).toHaveURL(/\/dashboard\?view=organize$/)
  await expect(page.getByTestId('game-card-trail')).toBeVisible()
})

test('selecting Personal replaces the club library with personal games', async ({ page }) => {
  await signIn(page)
  await page.goto('/dashboard?view=organize')
  await page.getByRole('button', { name: club.name }).click()
  await expect(page.getByTestId('game-card-rally')).toBeVisible()
  if (page.viewportSize()!.width >= 768) await page.goto('/org/members')
  await page.getByRole('button', { name: 'Personal', exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard\?view=organize$/)
  await expect(page.getByTestId('game-card-trail')).toBeVisible()
  await expect(page.getByTestId('game-card-rally')).toHaveCount(0)
})

for (const theme of ['light', 'dark'] as const) {
  test(`club quota summary in ${theme} mode`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
    await page.addInitScript(preference => localStorage.setItem('pointfinder-theme', preference), theme)
    await signIn(page)
    await page.goto('/admin')
    await page.getByRole('tab', { name: 'Organizations' }).click()
    await page.getByText(club.name, { exact: true }).click()
    const summary = page.getByTestId('admin-org-overrides-json')
    await expect(summary).toContainText('14 of 15 used')
    await expect(summary).toContainText('Over limit')
    await expect(summary).toContainText('July 31, 2027')
    await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /\bdark\b/ : /^(?!.*\bdark\b)/)
    await summary.screenshot({ path: info.outputPath(`quota-${theme}.png`) })
    for (const width of [390, 768, 1280, 1600]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await summary.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    }
  })
}

import { expect, test, type Page } from '@playwright/test'

/**
 * The public website on the browser build: navigation from a phone and a
 * keyboard, the three languages, both themes, reduced motion, missing images
 * and the promise that the page never scrolls sideways.
 */

const overflowFree = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

const heading = { en: 'Turn any place into an adventure.', pt: 'Transforma qualquer lugar numa aventura.', de: 'Mach jeden Ort zum Abenteuer.' } as const
const getStarted = { en: 'Get started', pt: 'Começar', de: 'Loslegen' } as const

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'browser', 'The homepage is the browser build; native opens the join screen')
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('stays within the viewport in every language and theme, from a small phone to a wide desktop', async ({ page }) => {
  await page.goto('/')
  for (const width of [320, 390, 768, 1024, 1280, 1600]) {
    await page.setViewportSize({ width, height: 900 })
    for (const dark of [false, true]) {
      await page.evaluate((value) => document.documentElement.classList.toggle('dark', value), dark)
      for (const language of ['en', 'pt', 'de'] as const) {
        // On phones the language picker lives inside the menu.
        if (width < 768) {
          await page.getByTestId('landing-menu-toggle').click()
          await page.getByTestId('landing-menu').getByTestId('landing-language').selectOption(language)
          await page.keyboard.press('Escape')
        } else {
          await page.getByTestId('landing-language').first().selectOption(language)
        }
        await expect(page.getByRole('heading', { level: 1 })).toContainText(heading[language])
        await expect(page.getByRole('link', { name: getStarted[language] }).first()).toBeVisible()
        expect(await overflowFree(page), `${width}px ${dark ? 'dark' : 'light'} ${language}`).toBe(true)
        // Sections keep their width all the way down the page.
        await page.mouse.wheel(0, 20000)
        expect(await overflowFree(page), `${width}px ${dark ? 'dark' : 'light'} ${language} scrolled`).toBe(true)
        await page.mouse.wheel(0, -20000)
      }
    }
  }
})

test('the phone menu opens and closes from the keyboard and reaches every section', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const toggle = page.getByTestId('landing-menu-toggle')
  const menu = page.getByTestId('landing-menu')
  await expect(menu).toBeHidden()

  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(menu.getByRole('link', { name: 'How it works' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(toggle).toBeFocused()

  await toggle.click()
  await menu.getByRole('link', { name: 'Pricing' }).click()
  await expect(menu).toBeHidden()
  await expect(page.locator('#pricing')).toBeInViewport()
  await expect(page.getByRole('link', { name: 'Start free' })).toHaveAttribute('href', '/register')

  // The theme and language live inside the menu on a phone.
  await toggle.click()
  await menu.getByTestId('landing-theme-toggle').click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await menu.getByTestId('landing-language').selectOption('de')
  await expect(page.getByRole('heading', { level: 1 })).toContainText(heading.de)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(heading.de)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
})

test('a keyboard reaches the skip link, the sections and sign-up on a desktop', async ({ page }) => {
  await page.goto('/')
  // The app shell renders after its async start; wait for the page before tabbing.
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main')).toBeFocused()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'For organizers' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#organizers')).toBeInViewport()
  await page.getByTestId('landing-theme-toggle').first().focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByRole('link', { name: 'Get started' }).first().focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/register$/)
  await expect(page.getByLabel(/Email/)).toBeVisible()
})

test('reads fine when every image is blocked and no hero motion plays under reduced motion', async ({ page }) => {
  await page.route(/\/landing\/.*\.(webp|png|svg)$/, (route) => route.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Force lazy artwork to load too, so every failed image collapses.
  for (const section of ['how-it-works', 'organizers', 'pricing']) {
    await page.locator(`#${section}`).scrollIntoViewIfNeeded()
  }
  await page.getByRole('heading', { name: 'Your next adventure starts here.' }).scrollIntoViewIfNeeded()
  await expect(page.locator('#main img')).toHaveCount(0)
  await expect(page.getByTestId('landing-board-card')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Out in the field. Always in the loop.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your next adventure starts here.' })).toBeVisible()
  expect(await page.locator('.landing-reveal').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
  expect(await overflowFree(page)).toBe(true)
  await page.setViewportSize({ width: 320, height: 568 })
  expect(await overflowFree(page)).toBe(true)
})

test('plays the hero arrival once when motion is allowed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  expect(await page.locator('.landing-reveal').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('landingReveal')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('the board can be played from the keyboard and follows the team on every screen', async ({ page }) => {
  await page.goto('/')
  const card = page.getByTestId('landing-board-card')
  const stops = [['Old town', 'Six'], ['Quiet wood', 'A pond'], ['Camp', 'Two'], ['Summit', 'A stack of stones']] as const
  for (const width of [320, 390, 768, 1024, 1280, 1600]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [base, answer] of stops) {
      await expect(card.getByRole('heading', { name: base })).toBeVisible()
      // The base being asked about is in view, clear of the card, and big enough to tap.
      const pin = (await page.getByRole('button', { name: base, exact: true }).boundingBox())!
      expect(pin.x, `${width}px ${base} left`).toBeGreaterThanOrEqual(0)
      expect(pin.x + pin.width, `${width}px ${base} right`).toBeLessThanOrEqual(width)
      expect(Math.min(pin.width, pin.height), `${width}px ${base} target`).toBeGreaterThanOrEqual(44)
      const box = (await card.boundingBox())!
      const apart = pin.x + pin.width <= box.x || pin.y + pin.height <= box.y || pin.y >= box.y + box.height
      expect(apart, `${width}px ${base} clear of the card`).toBe(true)
      await card.getByRole('button', { name: answer }).focus()
      await page.keyboard.press('Enter')
    }
    await expect(card.getByRole('link', { name: 'Make your own game' })).toHaveAttribute('href', '/register')
    await card.getByRole('button', { name: 'Play again' }).click()
    expect(await overflowFree(page)).toBe(true)
  }
})

test('every picture on the page loads, and the board has a night of its own', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('img', { name: /A board made of map tiles/ })).toHaveAttribute('src', '/landing/board-day.webp')
  await page.getByTestId('landing-theme-toggle').first().click()
  await expect(page.getByRole('img', { name: /A board made of map tiles/ })).toHaveAttribute('src', '/landing/board-night.webp')
  const images = page.locator('#main img')
  expect(await images.count()).toBeGreaterThan(8)
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded()
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { message: (await image.getAttribute('src')) ?? '' }).toBe(true)
  }
  await expect(page.getByTestId('landing-map-attribution').getByRole('link', { name: 'OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
  await expect(page.getByTestId('landing-map-attribution').getByRole('link', { name: 'CARTO' })).toHaveAttribute('href', 'https://carto.com/attributions')
})

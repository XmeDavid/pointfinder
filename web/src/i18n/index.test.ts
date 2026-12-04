import { expect, it } from 'vitest'
import i18n, { languageReady } from './index'

it('loads only the requested catalog and preserves regional language selection', async () => {
  await languageReady
  expect(i18n.t('playerApp.join.title')).toBe('Join your team')
  expect(i18n.hasResourceBundle('pt', 'translation')).toBe(false)
  expect(i18n.hasResourceBundle('de', 'translation')).toBe(false)
  await i18n.changeLanguage('pt-PT')
  expect(i18n.t('playerApp.join.title')).toBe('Entra na tua equipa')
  expect(i18n.hasResourceBundle('de', 'translation')).toBe(false)
  await i18n.changeLanguage('de-CH')
  expect(i18n.t('playerApp.join.title')).toBe('Tritt deinem Team bei')
  await i18n.changeLanguage('en')
  expect(i18n.t('playerApp.join.title')).toBe('Join your team')
})

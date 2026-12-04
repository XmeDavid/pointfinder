import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import en from '@pointfinder/i18n/locales/en.json'
import { reloadAppShell } from '@/app/staleBundle'
import { LanguageRecoveryNotice } from './LanguageRecoveryNotice'

vi.mock('@/app/staleBundle', () => ({ reloadAppShell: vi.fn(async () => {}) }))

it('offers a fresh-page retry only when the requested catalog is missing', async () => {
  const instance = createInstance()
  await instance.init({ lng: 'en-US', fallbackLng: 'en', resources: { en: { translation: en } } })
  render(<I18nextProvider i18n={instance}><LanguageRecoveryNotice /></I18nextProvider>)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await act(() => instance.changeLanguage('pt'))
  expect(screen.getByRole('alert')).toHaveTextContent(en.common.languageUnavailable)
  await userEvent.click(screen.getByRole('button', { name: en.errors.reload }))
  expect(reloadAppShell).toHaveBeenCalledWith(window)
  await act(() => instance.changeLanguage('en'))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import i18n from '@/i18n'
import { FaqPage } from './FaqPage'
import { NotFoundPage } from './NotFoundPage'
import { PrivacyPage } from './PrivacyPage'

const mount = (page: React.ReactNode) => render(<MemoryRouter>{page}</MemoryRouter>)
const words = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim()

afterEach(async () => { await i18n.changeLanguage('en') })

describe('PrivacyPage', () => {
  it('shows every word of the published policy, and its contents list reaches each section', () => {
    const policy = new DOMParser().parseFromString(readFileSync('public/privacy/index.html', 'utf8'), 'text/html')
    const { container } = mount(<PrivacyPage />)
    const shown = words(container.querySelector('main')!.textContent)
    const blocks = [...policy.querySelectorAll('header h1, header p, .updated, section h2, section p, section li, section th, section td')]
    expect(blocks.length).toBeGreaterThan(80)
    for (const block of blocks) expect(shown).toContain(words(block.textContent))
    const links = within(screen.getAllByRole('navigation', { name: 'On this page' })[0]).getAllByRole('link', { hidden: true })
    expect(links.length).toBeGreaterThanOrEqual(15)
    for (const link of links) expect(container.querySelector(link.getAttribute('href')!)).not.toBeNull()
    expect(container.querySelector('#deletion-request')).not.toBeNull()
  })

  it('says in the reader’s language that the policy is in English', async () => {
    await i18n.changeLanguage('de')
    mount(<PrivacyPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'Datenschutzerklärung' })).toBeInTheDocument()
    expect(screen.getByText(/nur auf Englisch/)).toBeInTheDocument()
  })
})

describe('FaqPage', () => {
  it.each(['en', 'pt', 'de'])('answers every question in %s', async (language) => {
    await i18n.changeLanguage(language)
    const { container } = mount(<FaqPage />)
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(21)
    expect(container.textContent).not.toMatch(/faq\.|scout|escuteir|pfadfinder/i)
  })
})

describe('NotFoundPage', () => {
  it('offers the start page and the other ways in', () => {
    mount(<NotFoundPage />)
    const targets = screen.getAllByRole('link').map((link) => link.getAttribute('href'))
    for (const target of ['/', '/join', '/live', '/login']) expect(targets).toContain(target)
  })
})

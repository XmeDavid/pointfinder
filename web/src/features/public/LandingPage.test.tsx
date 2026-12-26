import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import i18n from '@/i18n'
import { LandingPage } from './LandingPage'

function Location() {
  const location = useLocation()
  return <span data-testid="location">{`${location.pathname}${location.search}`}</span>
}

function mount() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Location />
    </MemoryRouter>,
  )
}

const menuToggle = () => screen.getByTestId('landing-menu-toggle')
const menu = () => screen.getByTestId('landing-menu')

beforeEach(async () => {
  window.localStorage.clear()
  document.documentElement.classList.remove('dark')
  await i18n.changeLanguage('en')
})

afterEach(() => {
  document.documentElement.classList.remove('dark')
})

describe('LandingPage', () => {
  it('sends every call to action to sign-up and keeps the footer links', () => {
    mount()
    const getStarted = screen.getAllByRole('link', { name: 'Get started' })
    expect(getStarted.length).toBeGreaterThan(0)
    for (const link of getStarted) expect(link).toHaveAttribute('href', '/register')
    expect(screen.getByRole('link', { name: 'Start free' })).toHaveAttribute('href', '/register')
    expect(screen.getByRole('link', { name: 'Start monthly' })).toHaveAttribute('href', '/register')
    expect(screen.getByTestId('landing-download-ios')).toHaveAttribute('href', 'https://apps.apple.com/app/pointfinder/id6759060734')
    expect(screen.getByTestId('landing-download-android')).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=com.prayer.pointfinder')
    expect(screen.getByRole('link', { name: 'Contact us' })).toHaveAttribute('href', expect.stringMatching(/^mailto:info@pointfinder\.pt/))
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy')
    expect(screen.getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/faq')
  })

  it('goes straight to sign-up when Get started is clicked', () => {
    mount()
    fireEvent.click(screen.getAllByRole('link', { name: 'Get started' })[0])
    expect(screen.getByTestId('location')).toHaveTextContent('/register')
  })

  it('opens and closes the phone menu from the keyboard and returns focus to the button', () => {
    mount()
    expect(menu()).not.toBeVisible()
    expect(menuToggle()).toHaveAttribute('aria-expanded', 'false')
    expect(menuToggle()).toHaveAccessibleName('Open menu')

    fireEvent.click(menuToggle())
    expect(menu()).toBeVisible()
    expect(menuToggle()).toHaveAttribute('aria-expanded', 'true')
    expect(menuToggle()).toHaveAccessibleName('Close menu')
    const links = within(menu()).getAllByRole('link')
    expect(links[0]).toHaveAttribute('href', '#how-it-works')
    expect(document.activeElement).toBe(links[0])

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(menu()).not.toBeVisible()
    expect(document.activeElement).toBe(menuToggle())

    fireEvent.click(menuToggle())
    fireEvent.click(within(menu()).getByRole('link', { name: 'Pricing' }))
    expect(menu()).not.toBeVisible()
  })

  it('switches the language for the whole page', async () => {
    mount()
    const [select] = screen.getAllByTestId('landing-language')
    fireEvent.change(select, { target: { value: 'pt' } })
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Transforma qualquer lugar numa aventura.'))
    expect(screen.getAllByRole('link', { name: 'Começar' }).length).toBeGreaterThan(0)
    fireEvent.change(select, { target: { value: 'de' } })
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mach jeden Ort zum Abenteuer.'))
  })

  it('switches the theme with the same preference the app uses', async () => {
    mount()
    const [toggle] = screen.getAllByTestId('landing-theme-toggle')
    expect(toggle).toHaveAccessibleName('Switch to the dark theme')
    fireEvent.click(toggle)
    expect(document.documentElement).toHaveClass('dark')
    expect(window.localStorage.getItem('pointfinder-theme')).toBe('dark')
    await waitFor(() => expect(toggle).toHaveAccessibleName('Switch to the light theme'))
    fireEvent.click(toggle)
    expect(document.documentElement).not.toHaveClass('dark')
    expect(window.localStorage.getItem('pointfinder-theme')).toBe('light')
  })

  it('keeps the page readable when pictures fail to load', () => {
    mount()
    fireEvent.error(screen.getByRole('img', { name: /A board made of map tiles/ }))
    // The little game is played by looking at the board, so it leaves with it.
    expect(screen.queryByTestId('landing-board-card')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Old town' })).not.toBeInTheDocument()
    for (const image of document.querySelectorAll('img[src^="/landing/"]')) fireEvent.error(image)
    expect(document.querySelector('img[src^="/landing/"]')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Place your bases' })).toBeVisible()
    expect(screen.getByRole('heading', { name: /Out in the field\.\s+Always in the loop\./ })).toBeVisible()
    expect(screen.getByRole('link', { name: 'OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
    expect(screen.getByRole('link', { name: 'CARTO' })).toHaveAttribute('href', 'https://carto.com/attributions')
  })

  it('tells how a game works, what it needs and what an organizer sees', () => {
    mount()
    for (const name of ['Place your bases', 'Leave something to find', 'Send your teams out', 'Pack light', 'Answers come to you', 'Help a stuck team', 'Your next adventure starts here.']) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    }
    expect(screen.getByRole('img', { name: /live workspace/ })).toHaveAttribute('src', '/landing/workspace.webp')
    expect(screen.getByText(/Costa de Lavos, Portugal/)).toBeInTheDocument()
    for (const link of screen.getAllByRole('link', { name: 'Join a game' })) expect(link).toHaveAttribute('href', '/join')
  })

  describe('the board', () => {
    const card = () => screen.getByTestId('landing-board-card')
    const answer = (name: string) => fireEvent.click(within(card()).getByRole('button', { name }))

    it('is a game from the first base to the last', () => {
      mount()
      expect(card()).toHaveTextContent('Base 1 of 4')
      answer('Five')
      expect(within(card()).getByRole('status')).toHaveTextContent('Not that one.')
      expect(within(card()).getByRole('button', { name: 'Five' })).toBeDisabled()
      answer('Six')
      expect(within(card()).getByRole('status')).toHaveTextContent('Next stop: Quiet wood.')
      expect(screen.getByRole('button', { name: 'Old town, solved' })).toBeDisabled()
      answer('A pond')
      answer('Two')
      answer('A stack of stones')
      expect(within(card()).getByRole('heading', { name: 'All four bases found' })).toBeVisible()
      expect(within(card()).getByRole('link', { name: 'Make your own game' })).toHaveAttribute('href', '/register')
      answer('Play again')
      expect(card()).toHaveTextContent('Base 1 of 4')
      expect(screen.getByRole('button', { name: 'Old town' })).toBeEnabled()
    })

    it('lets the visitor pick any base, and comes back to the ones left', () => {
      mount()
      fireEvent.click(screen.getByRole('button', { name: 'Summit' }))
      expect(within(card()).getByRole('heading', { name: 'Summit' })).toBeVisible()
      answer('A stack of stones')
      expect(within(card()).getByRole('heading', { name: 'Old town' })).toBeVisible()
    })
  })

  it('starts monthly with a yearly savings offer and switches billing periods explicitly', () => {
    mount()
    const group = screen.getByRole('group', { name: 'Billing cycle' })
    expect(within(group).getAllByRole('button')[0]).toHaveAccessibleName('Monthly')
    expect(within(group).getByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('€3.99')).toBeInTheDocument()
    expect(screen.getByText('/ month')).toBeInTheDocument()
    expect(screen.queryByText('€30')).not.toBeInTheDocument()
    expect(screen.getByText('Save €17.88 a year with yearly billing')).toBeInTheDocument()
    fireEvent.click(within(group).getByRole('button', { name: 'Yearly' }))
    expect(within(group).getByRole('button', { name: 'Yearly' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('€30')).toBeInTheDocument()
    expect(screen.getByText('/ year')).toBeInTheDocument()
    expect(screen.getByText('Save €17.88 vs monthly')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start yearly' })).toHaveAttribute('href', '/register')
    fireEvent.click(within(group).getByRole('button', { name: 'Monthly' }))
    expect(within(group).getByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('€3.99')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start monthly' })).toHaveAttribute('href', '/register')
  })
})

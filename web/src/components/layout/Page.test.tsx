import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { accountAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import { useAuthStore } from '@/lib/auth/store'
import { AppFrame } from './AppFrame'
import { PageHeader } from './PageHeader'
import { PageRow, PageSection } from './PageSection'
import { PageTabs } from './PageTabs'

const user = { id: 'u', email: 'op@example.test', name: 'Op', role: 'operator' as const, createdAt: '2026-01-01T00:00:00Z' }
const signOut = () => useAuthStore.setState({ user: null, isAuthenticated: false, accessToken: null, hasHydrated: true })
beforeEach(signOut)
afterEach(signOut)

describe('AppFrame', () => {
  it.each([
    ['/dashboard', 'Home'],
    ['/dashboard?view=play', 'Play'],
    ['/dashboard?view=organize', 'Organize'],
    ['/org/members', 'Organize'],
  ])('marks where %s belongs in both navigations', async (route, name) => {
    useAuthStore.setState({ user, isAuthenticated: true, accessToken: 'token' })
    await renderPlayer(<AppFrame>page</AppFrame>, { auth: null, route })
    for (const nav of ['main-nav', 'phone-nav']) {
      const links = within(screen.getByTestId(nav)).getAllByRole('link')
      expect(links.filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent)).toEqual([name])
    }
  })

  it('marks nothing on a page outside the three places, and offers a player no Organize', async () => {
    await renderPlayer(<AppFrame>page</AppFrame>, { auth: null, account: accountAuth, route: '/profile' })
    const links = within(screen.getByTestId('phone-nav')).getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['Home', 'Play'])
    expect(links.some((link) => link.hasAttribute('aria-current'))).toBe(false)
  })
})

describe('page pieces', () => {
  it('moves focus to the title of a new page', async () => {
    await renderPlayer(<PageHeader title="Members" back={{ to: '/', label: 'Games' }} />, { auth: null })
    expect(screen.getByRole('heading', { level: 1, name: 'Members' })).toHaveFocus()
    expect(screen.getByRole('link', { name: 'Games' })).toHaveAttribute('href', '/')
  })

  it('names each section and switches tabs', async () => {
    let chosen = ''
    await renderPlayer(
      <PageTabs tabs={[{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }]} value="a" onChange={(tab) => { chosen = tab }}>
        <PageSection title="About you"><PageRow label="Name">Ana</PageRow></PageSection>
      </PageTabs>,
      { auth: null },
    )
    expect(within(screen.getByRole('region', { name: 'About you' })).getByText('Ana')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'Second' }))
    expect(chosen).toBe('b')
  })
})

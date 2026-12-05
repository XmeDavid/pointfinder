import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation, useRoutes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { accountAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import { DiscoverySection } from '@/features/user-home/DiscoverySection'
import { classifyLink } from '@/platform/tauri/deepLinks'
import { playerRoutes } from './routes'

function Routes() { return useRoutes(playerRoutes) }

function Location() {
  const location = useLocation()
  return <output data-testid="entry-location">{location.pathname}{location.search}</output>
}

it('keeps a restored player on their base but does not recreate a visit from history', async () => {
  const { services } = await renderPlayer(<><Routes /><Location /></>, { route: '/base/b1?token=old&tab=details' })
  expect(await screen.findByTestId('entry-location')).toHaveTextContent('/base/b1?tab=details')
  expect(services.client.session.current.kind).toBe('player')
  expect(await services.queue.list()).toEqual([])
})

it('keeps the browser account page outside the play handoff', async () => {
  await renderPlayer(<><Routes /><Location /></>, { auth: null, account: accountAuth, route: '/account' })
  expect(await screen.findByTestId('entry-location')).toHaveTextContent('/profile')
  expect(screen.queryByTestId('player-app-handoff')).not.toBeInTheDocument()
})

it('distinguishes a native join, a proof-free base handoff, and the original printed tag', () => {
  const base = '12345678-1111-2222-3333-123456789abc'
  expect(classifyLink('https://pointfinder.pt/join?v=1&code=FOX123')).toMatchObject({ kind: 'join', code: 'FOX123' })
  expect(classifyLink(`https://pointfinder.ch/tag/${base}?v=1`)).toMatchObject({ kind: 'base', baseId: base })
  expect(classifyLink(`https://pointfinder.pt/tag/${base}?t=scanned`)).toMatchObject({ kind: 'tag', tag: { baseId: base, token: 'scanned' } })
  expect(classifyLink(`https://pointfinder.pt/tag/${base}?t=scanned`, 'current')).toEqual({ kind: 'base', baseId: base, url: `https://pointfinder.pt/tag/${base}?v=1` })
})

it('keeps Explore browsable without creating a browser participation', async () => {
  const { services } = await renderPlayer(<DiscoverySection />, { auth: null, account: accountAuth, path: '/explore', route: '/explore' })
  const join = vi.spyOn(services.account.api.explore, 'join')
  await userEvent.click(await screen.findByRole('button', { name: /Coastal trail/i }, { timeout: 5000 }))
  await userEvent.click(screen.getByRole('button', { name: 'Start exploring' }))
  expect(await screen.findByTestId('elsewhere')).toBeVisible()
  expect(join).not.toHaveBeenCalled()
  expect(services.client.session.current.kind).toBe('none')
})

it.each(['/join?v=1&code=FOX123', '/join/FOX123', '/join?joinCode=FOX123'])('hands %s to the app without joining', async route => {
  await renderPlayer(<Routes />, { auth: null, route })
  expect(await screen.findByText('FOX123')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open PointFinder' })).toHaveAttribute('href', 'https://pointfinder.pt/join?v=1&code=FOX123')
  expect(screen.queryByTestId('player-join-submit-btn')).not.toBeInTheDocument()
})

it('offers the stores and explains an unsupported link without guessing a code', async () => {
  await renderPlayer(<Routes />, { auth: null, route: '/join?v=8&code=FOX123' })
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByText('FOX123')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Download on the App Store' })).toHaveAttribute('href', 'https://apps.apple.com/app/pointfinder/id6759060734')
  expect(screen.getByRole('link', { name: 'Get it on Google Play' })).toHaveAttribute('href', 'https://play.google.com/store/apps/details?id=com.prayer.pointfinder')
})

it.each([['/map', '/join'], ['/base/b1?token=discard-me', '/join'], ['/base/12345678-1111-2222-3333-123456789abc?token=discard-me', '/tag/12345678-1111-2222-3333-123456789abc'], ['/tag/12345678-1111-2222-3333-123456789abc?t=discard-me', '/tag/12345678-1111-2222-3333-123456789abc']])('never transfers a saved proof from %s', async (route, path) => {
  const { services } = await renderPlayer(<Routes />, { auth: null, route })
  expect(await screen.findByRole('link', { name: 'Open PointFinder' })).toHaveAttribute('href', `https://pointfinder.pt${path}?v=1`)
  expect(await services.queue.list()).toEqual([])
})

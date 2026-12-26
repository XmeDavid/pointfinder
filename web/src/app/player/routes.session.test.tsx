import { beforeAll, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { useRoutes } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { accountAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import { server } from '@/test/msw/server'
import { playerRoutes } from './routes'

function PlayerRoutes() {
  return useRoutes(playerRoutes)
}

beforeAll(async function preloadSessionRouteModules() {
  await Promise.all([import('@/features/player/InboxScreen'), import('@/features/player/Join')])
})

it('returns a retired player to join and keeps their account available for recovery', async () => {
  await Promise.all([import('@/features/player/InboxScreen'), import('@/features/player/Join')])
  const denied = vi.fn(() => new HttpResponse(null, { status: 401 }))
  server.use(http.get('/api/player/notifications', denied))
  const { services } = await renderPlayer(<PlayerRoutes />, { route: '/inbox', account: accountAuth })

  expect(await screen.findByTestId('player-join-recover-link', {}, { timeout: 4000 })).toHaveAttribute('href', '/join/recover')
  expect(screen.getByTestId('join-signed-in')).toHaveTextContent(accountAuth.email)
  expect(services.client.session.current.kind).toBe('none')
  expect(denied).toHaveBeenCalledTimes(1)
})

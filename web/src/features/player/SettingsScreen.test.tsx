import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { accountAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import SettingsScreen from './SettingsScreen'

describe('SettingsScreen', () => {
  it('shows game, team, progress and device facts', async () => {
    await renderPlayer(<SettingsScreen />)
    expect(await screen.findByText('Serra da Estrela')).toBeInTheDocument()
    expect(screen.getByText('Falcons')).toBeInTheDocument()
    expect(screen.getByText('David')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('settings-total-bases')).toHaveTextContent('3'))
    expect(screen.getByTestId('settings-completed')).toHaveTextContent('1')
    expect(screen.getByTestId('settings-pending-actions')).toHaveTextContent('0')
  })

  const snapshotWithLanguage = (contentLanguage: string | null) => http.get('/api/games/:gameId/snapshot', () => HttpResponse.json({
    stateVersion: 4, serverTime: '2026-09-05T10:30:00Z', game: { id: 'g1', name: 'Serra da Estrela', status: 'live', contentLanguage },
    team: { id: 'team1', name: 'Falcons', memberCount: 4 }, progress: [], submissions: [], uploadSessions: [],
  }))

  it('names the language the game content is written in', async () => {
    server.use(snapshotWithLanguage('pt'))
    await renderPlayer(<SettingsScreen />)
    expect(await screen.findByTestId('settings-content-language')).toHaveTextContent('Portuguese')
  })

  it('says when the organizer did not name the content language', async () => {
    server.use(snapshotWithLanguage(null))
    await renderPlayer(<SettingsScreen />)
    expect(await screen.findByTestId('settings-content-language')).toHaveTextContent('Not specified')
  })

  it('offers to save progress when the phone has no account', async () => {
    await renderPlayer(<SettingsScreen />)
    expect(await screen.findByTestId('settings-save-progress')).toHaveAttribute('href', '/account')
    expect(screen.queryByTestId('settings-sign-out')).not.toBeInTheDocument()
  })

  it('offers to save this game to the signed-in account, or sign out', async () => {
    const { services } = await renderPlayer(<SettingsScreen />, { account: accountAuth })
    const signedIn = await screen.findByTestId('settings-account-signed-in')
    expect(signedIn).toHaveTextContent('ana@example.com')
    expect(screen.getByTestId('settings-save-progress')).toHaveTextContent('Save this game to ana@example.com')
    await userEvent.click(screen.getByTestId('settings-sign-out'))
    await userEvent.click(screen.getByTestId('confirm-action-btn'))
    await waitFor(() => expect(services.account.session.current.kind).toBe('none'))
  })

  it('keeps account deletion out of game settings', async () => {
    const resent = vi.fn(); const unlinked = vi.fn(); const deleted = vi.fn()
    server.use(
      http.get('/api/player/account', () => unlinked.mock.calls.length ? HttpResponse.json({ linked: false, email: null, name: null, emailVerified: false }) : HttpResponse.json({ linked: true, email: 'ana@example.com', name: 'Ana', emailVerified: false })),
      http.post('/api/account/resend-verification', () => { resent(); return HttpResponse.json({ message: 'sent' }) }),
      http.delete('/api/player/account/link', async ({ request }) => { expect(await request.json()).toEqual({ accountAccessToken: accountAuth.accessToken }); unlinked(); return HttpResponse.json({ linked: false, email: null, name: null, emailVerified: false }) }),
      http.delete('/api/account', () => { deleted(); return new HttpResponse(null, { status: 204 }) }),
    )
    await renderPlayer(<SettingsScreen />, { account: accountAuth })
    const linked = await screen.findByTestId('settings-account-linked')
    expect(linked).toHaveTextContent('ana@example.com')
    expect(linked).toHaveTextContent('Email not confirmed yet')
    await userEvent.click(screen.getByTestId('settings-resend-verification'))
    await waitFor(() => expect(resent).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('settings-account-unverified')).toHaveTextContent('Email sent.')
    expect(screen.queryByTestId('settings-delete-account')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name:'Manage my account' })).toHaveAttribute('href','/profile')
    await userEvent.click(screen.getByTestId('settings-unlink'))
    await userEvent.click(screen.getByTestId('confirm-action-btn'))
    await waitFor(() => expect(unlinked).toHaveBeenCalledTimes(1))
    expect(await screen.findByTestId('settings-account-signed-in')).toBeInTheDocument()
  })

  it('leaves the game after a plain confirmation when nothing is queued', async () => {
    const { services } = await renderPlayer(<SettingsScreen />)
    await screen.findByText('Serra da Estrela')
    await userEvent.click(screen.getByRole('button', { name: 'Leave Game' }))
    expect(screen.getByText('Leave Game?')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('confirm-action-btn'))
    await waitFor(() => expect(services.client.session.current.kind).toBe('none'))
  })

  it('warns about unsynced actions before leaving', async () => {
    await renderPlayer(<SettingsScreen />, {
      pending: [{ type: 'check_in', id: 'q1', gameId: 'g1', baseId: 'b2', proof: { type: 'nfc', token: 't' }, createdAt: '2026-09-05T09:00:00Z', attempts: 0, nextAttemptAt: Date.now() + 60_000, state: 'pending' }],
    })
    await waitFor(() => expect(screen.getByTestId('settings-pending-actions')).toHaveTextContent('1'))
    await userEvent.click(screen.getByRole('button', { name: 'Leave Game' }))
    expect(screen.getByText('Unsynced Actions')).toBeInTheDocument()
    expect(screen.getByText(/1 unsynced action/)).toBeInTheDocument()
  })

  it('deletes the account and ends the session', async () => {
    const deleted = vi.fn()
    server.use(http.delete('/api/player/me', () => { deleted(); return new HttpResponse(null, { status: 204 }) }))
    const { services } = await renderPlayer(<SettingsScreen />)
    await screen.findByText('Serra da Estrela')
    await userEvent.click(screen.getByRole('button', { name: 'Delete Account' }))
    await userEvent.click(screen.getByTestId('confirm-action-btn'))
    await waitFor(() => expect(deleted).toHaveBeenCalled())
    await waitFor(() => expect(services.client.session.current.kind).toBe('none'))
  })

  it('keeps the session and explains when deletion fails', async () => {
    server.use(http.delete('/api/player/me', () => HttpResponse.json({ message: 'Server exploded' }, { status: 500 })))
    const { services } = await renderPlayer(<SettingsScreen />)
    await screen.findByText('Serra da Estrela')
    await userEvent.click(screen.getByRole('button', { name: 'Delete Account' }))
    await userEvent.click(screen.getByTestId('confirm-action-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Server exploded|Could not delete/)
    expect(services.client.session.current.kind).toBe('player')
  })
})

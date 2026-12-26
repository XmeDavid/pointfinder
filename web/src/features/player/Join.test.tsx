import { describe, expect, it } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { accountAuth, memoryPlatform, renderPlayer } from '@/features/player/test/renderPlayer'
import { useToastStore } from '@/hooks/useToast'
import { createServices } from '@/app/player/client'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { vi } from 'vitest'
import Join from './Join'

describe('Join', () => {
  it('sends saved proof and waits for an explicit choice before forgetting it', async () => {
    const sent = vi.fn()
    server.use(http.post('/api/auth/player/join', async ({ request }) => {
      sent(await request.json())
      return HttpResponse.json({ code: 'GUEST_RESUME_INVALID' }, { status: 400 })
    }))
    const { services } = await renderPlayer(<Join />, { auth: null, route: '/join' })
    await services.guestResume.remember({ token: 'old-session', player: { id: 'p', deviceId: 'old', displayName: 'Scout' }, team: { id: 't', color: '#fff', name: 'Falcons' }, game: { id: 'g', description: '', name: 'Camp', status: 'live' }, guestResume: { joinCode: 'FOREST', secret: 'saved-proof' } })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), 'forest')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Scout')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your saved guest access no longer works')
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ resumeSecret: 'saved-proof' }))
    await userEvent.click(screen.getByRole('button', { name: /Forget saved/ }))
    expect(await services.guestResume.read('FOREST')).toBeNull()
    expect(sent).toHaveBeenCalledTimes(1)
  })

  it('stores the server proof under the team code after a one-time rejoin', async () => {
    const issued = 'RJ1234567890ABCDEF'
    server.use(http.post('/api/auth/player/join', async ({ request }) => {
      const body = await request.json() as { joinCode: string }
      expect(body.joinCode).toBe(issued)
      return HttpResponse.json({ token: 'session', player: { id: 'guest', displayName: 'Scout' }, team: { id: 'team', name: 'Falcons' }, game: { id: 'g', status: 'live' }, guestResume: { joinCode: 'FOREST', secret: 'test-proof' } })
    }))
    const { services } = await renderPlayer(<Join />, { auth: null, route: '/join' })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), issued)
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Scout')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    await waitFor(async () => expect(await services.guestResume.read('FOREST')).toBe('test-proof'))
    expect(await services.guestResume.read(issued)).toBeNull()
  })

  it('explains an expired or used code without creating a player', async () => {
    server.use(http.post('/api/auth/player/join', () => HttpResponse.json({ code: 'REJOIN_CODE_INVALID_OR_EXPIRED' }, { status: 400 })))
    const { services } = await renderPlayer(<Join />, { auth: null, route: '/join' })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), 'RJ1234567890ABCDEF')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Scout')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Ask the organizer for another')
    expect(services.client.session.current.kind).toBe('none')
  })

  it.each(['FOREST', 'RJ1234567890ABCDEF'])('keeps the issued proof after a local write failure joining with %s', async (code) => {
    const platform = await memoryPlatform(null)
    const writes = vi.spyOn(platform.secrets!, 'set').mockRejectedValueOnce(new Error('storage busy'))
    const join = vi.fn(() => HttpResponse.json({ token: 'session', player: { id: 'guest', displayName: 'Scout' }, team: { id: 'team', name: 'Falcons' }, game: { id: 'g', status: 'live' }, guestResume: { joinCode: 'FOREST', secret: 'issued-proof' } }))
    const enroll = vi.fn(async ({ request }: { request: Request }) => {
      const { secret } = await request.json()
      return HttpResponse.json({ joinCode: secret === 'issued-proof' ? 'FOREST' : null })
    })
    server.use(http.post('/api/auth/player/join', join), http.post('/api/player/guest-resume', enroll))
    const { services } = await renderPlayer(<Join />, { platform, route: '/join', path: '/join' })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), code)
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Scout')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    await waitFor(() => expect(services.client.session.current.kind).toBe('player'))
    const next = code === 'FOREST' ? services : await createServices(platform)
    await next.client.api.player.account()
    await waitFor(async () => expect(await platform.secrets!.get('guest-resume.team.FOREST')).toBe('issued-proof'))
    expect(enroll).toHaveBeenCalledTimes(1)
    await waitFor(async () => expect(await services.guestResume.read('FOREST')).toBe('issued-proof'))
    expect(useToastStore.getState().toasts.some(toast => toast.message.includes('joined'))).toBe(true)
    expect(writes.mock.calls.every(([, value]) => value === 'issued-proof')).toBe(true)
    expect(join).toHaveBeenCalledTimes(1)
  })

  it('retries only the local save when neither secret write succeeds', async () => {
    const platform = await memoryPlatform(null)
    vi.spyOn(platform.secrets!, 'set').mockRejectedValueOnce(new Error('busy')).mockRejectedValueOnce(new Error('busy'))
    const join = vi.fn(() => HttpResponse.json({ token: 'session', player: { id: 'guest', displayName: 'Scout' }, team: { id: 'team', name: 'Falcons' }, game: { id: 'g', status: 'live' }, guestResume: { joinCode: 'FOREST', secret: 'issued-proof' } }))
    server.use(http.post('/api/auth/player/join', join))
    const { services } = await renderPlayer(<Join />, { platform, route: '/join', path: '/join' })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), 'RJ1234567890ABCDEF')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Scout')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/joined/i)
    expect(screen.queryByTestId('player-join-submit-btn')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(services.client.session.current.kind).toBe('player'))
    expect(await services.guestResume.read('FOREST')).toBe('issued-proof')
    expect(join).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['interrupted session save', 'FOREST'],
    ['sign-out before enrollment', 'RJ1234567890ABCDEF'],
  ])('uses the journaled proof on an explicit team join after %s', async (interruption, firstCode) => {
    const platform = await memoryPlatform(null)
    vi.spyOn(platform.secrets!, 'set').mockRejectedValueOnce(new Error('team storage busy'))
    if (interruption === 'interrupted session save') vi.spyOn(platform.tokens, 'save').mockRejectedValueOnce(new Error('interrupted'))
    const requests: { joinCode: string; resumeSecret?: string }[] = []
    server.use(http.post('/api/auth/player/join', async ({ request }) => {
      const body = await request.json() as typeof requests[number]
      requests.push(body)
      const id = requests.length === 1 || body.resumeSecret === 'issued-proof' ? 'original' : 'new-seat'
      return HttpResponse.json({ token: 'session', player: { id, displayName: 'Scout' }, team: { id: 'team', name: 'Falcons' }, game: { id: 'g', status: 'live' }, guestResume: { joinCode: 'FOREST', secret: 'issued-proof' } })
    }))
    async function submit(code: string) {
      await userEvent.type(await screen.findByTestId('player-join-code-input'), code)
      await userEvent.type(screen.getByTestId('player-join-name-input'), 'Scout')
      await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    }
    const options = { platform, route: '/join', path: '/join' }
    const first = await renderPlayer(<Join />, options)
    await submit(firstCode)
    if (interruption === 'interrupted session save') await screen.findByRole('alert')
    else {
      await waitFor(() => expect(first.services.client.session.current.kind).toBe('player'))
      await first.services.client.session.logout()
    }
    cleanup()
    const restart = await renderPlayer(<Join />, options)
    expect(restart.services.client.session.current.kind).toBe('none')
    expect(requests).toHaveLength(1)
    await submit('forest')
    await waitFor(() => expect(restart.services.client.session.current.kind).toBe('player'))
    expect(requests.map(({ joinCode, resumeSecret }) => [joinCode, resumeSecret])).toEqual([
      [firstCode, undefined], ['FOREST', 'issued-proof'],
    ])
    expect(restart.services.client.session.current).toMatchObject({ playerId: 'original' })
  })

  it('joins with a typed code and name, then holds a player session', async () => {
    const { services } = await renderPlayer(<Join />, { auth: null, route: '/join' })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), 'falcons1')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'David')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    await waitFor(() => expect(services.client.session.current.kind).toBe('player'))
    expect(services.client.session.current).toMatchObject({ teamName: 'Falcons', displayName: 'David' })
  })

  it('explains an unknown code and stays on the form', async () => {
    const { services } = await renderPlayer(<Join />, { auth: null, route: '/join' })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), 'BADCODE')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'David')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent("That code doesn't match any team.")
    expect(services.client.session.current.kind).toBe('none')
  })

  it('prefills the code from a join link and hides the scanner in a browser', async () => {
    await renderPlayer(<Join />, { auth: null, route: '/join?code=https%3A%2F%2Fpointfinder.pt%2Fjoin%3Fcode%3Dabc123' })
    expect(await screen.findByTestId('player-join-code-input')).toHaveValue('ABC123')
    expect(screen.queryByTestId('player-join-scan-btn')).not.toBeInTheDocument()
    expect(screen.queryByTestId('disclosure-continue-btn')).not.toBeInTheDocument()
  })

  it('joins as the signed-in account and gets an existing participation back', async () => {
    const body = vi.fn()
    server.use(http.post('/api/account/join', async ({ request }) => {
      body(await request.json())
      return HttpResponse.json({ token: 'recovered-token', player: { id: 'p9', displayName: 'Ana', deviceId: 'dev' }, team: { id: 'team9', name: 'Owls', color: '#8b5cf6' }, game: { id: 'g1', name: 'Serra da Estrela', description: '', status: 'live', tileSource: 'osm' } })
    }))
    const { services } = await renderPlayer(<Join />, { auth: null, route: '/join', account: accountAuth })
    expect(await screen.findByTestId('join-signed-in')).toHaveTextContent('ana@example.com')
    expect(screen.queryByTestId('player-join-sign-in-link')).not.toBeInTheDocument()
    const redeem = vi.fn(() => HttpResponse.json({}, { status: 400 }))
    server.use(http.post('/api/auth/player/join', redeem))
    await userEvent.type(screen.getByTestId('player-join-code-input'), 'RJ1234567890ABCDEF')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Ana')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/guest.*sign out/i)
    expect(redeem).not.toHaveBeenCalled()
    expect(body).not.toHaveBeenCalled()
    await userEvent.clear(screen.getByTestId('player-join-code-input'))
    await userEvent.type(screen.getByTestId('player-join-code-input'), 'owls01')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    await waitFor(() => expect(services.client.session.current).toMatchObject({ kind: 'player', playerId: 'p9', teamName: 'Owls' }))
    expect(body).toHaveBeenCalledWith(expect.objectContaining({ joinCode: 'OWLS01', displayName: 'Ana' }))
  })

  it('offers sign-in and account creation to a phone without an account', async () => {
    await renderPlayer(<Join />, { auth: null, route: '/join' })
    expect(await screen.findByTestId('player-join-sign-in-link')).toHaveAttribute('href', '/join/account?mode=signIn&next=/join')
    expect(screen.getByTestId('player-join-create-link')).toHaveAttribute('href', '/join/account?next=/join')
    expect(screen.queryByTestId('join-signed-in')).not.toBeInTheDocument()
  })

  it('signs the account out from the join screen', async () => {
    const { services } = await renderPlayer(<Join />, { auth: null, route: '/join', account: accountAuth })
    await userEvent.click(await screen.findByTestId('join-sign-out'))
    await waitFor(() => expect(services.account.session.current.kind).toBe('none'))
    expect(await screen.findByTestId('player-join-sign-in-link')).toBeInTheDocument()
  })

  it.each([
    [404, 'INVALID_JOIN_CODE', /doesn't match any team/],
    [409, 'TEAM_FULL', /team is full/],
    [409, 'GAME_ENDED', /game is over/],
    [409, 'GAME_NOT_ACTIVE', /not open yet/],
  ])('puts a %i %s refusal on the code, ready to be typed over', async (status, code, message) => {
    server.use(http.post('/api/auth/player/join', () => HttpResponse.json({ code, message: 'server words' }, { status })))
    await renderPlayer(<Join />, { auth: null, route: '/join' })
    const input = await screen.findByTestId<HTMLInputElement>('player-join-code-input')
    await userEvent.type(input, 'k7qf2mxa')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Ana')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(input).toHaveAccessibleDescription(message)
    expect(input).toHaveFocus()
    expect(input.selectionEnd! - input.selectionStart!).toBe(8)
  })

  it('keeps the code and the name when the connection drops, and does not blame the code', async () => {
    server.use(http.post('/api/auth/player/join', () => HttpResponse.error()))
    await renderPlayer(<Join />, { auth: null, route: '/join' })
    await userEvent.type(await screen.findByTestId('player-join-code-input'), 'k7qf2mxa')
    await userEvent.type(screen.getByTestId('player-join-name-input'), 'Ana')
    await userEvent.click(screen.getByTestId('player-join-submit-btn'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/No connection/)
    expect(screen.getByTestId('player-join-code-input')).toHaveValue('k7qf2mxa')
    expect(screen.getByTestId('player-join-code-input')).not.toBeInvalid()
    expect(screen.getByTestId('player-join-name-input')).toHaveValue('Ana')
  })
})

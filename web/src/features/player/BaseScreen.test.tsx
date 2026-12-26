import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import { useNavigate } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { memoryPlatform, renderPlayer } from '@/features/player/test/renderPlayer'
import BaseScreen from './BaseScreen'
import * as platform from '@/platform'
import * as nfc from '@/platform/nfc'
import * as geolocation from '@/platform/geolocation'
import { clearArrivalNotices, getArrivalNotices } from '@/app/player/arrivalNotices'

afterEach(() => clearArrivalNotices())

const NOT_VISITED = { baseId: 'b1', challengeTitle: 'The old mill', lat: 40.09, lng: -8.87, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, status: 'not_visited', checkedInAt: null, challengeId: 'c1', submissionStatus: null }

/** Stateful fixture: a check-in moves the base to checked_in, like the real server. */
function progressOverride(initial: Array<Record<string, unknown>>, gameStatus: 'setup' | 'live' | 'ended' = 'live', answerType = 'text', presence = false) {
  let progress = initial
  let acceptCheckIn!: () => void
  const checkedIn = new Promise<void>(resolve => { acceptCheckIn = resolve })
  server.use(
    http.post('/api/player/games/:gameId/bases/:baseId/check-in', async ({ params, request }) => {
      const body = (await request.json()) as { method?: string; token?: string }
      if (body.method !== 'nfc') return HttpResponse.json({ status: 400, message: 'Wrong method', code: 'CHECK_IN_METHOD_MISMATCH' }, { status: 400 })
      if (body.token === 'wrong') return HttpResponse.json({ status: 400, message: 'Invalid check-in token', code: 'CHECK_IN_TOKEN_INVALID' }, { status: 400 })
      progress = progress.map((p) => (p.baseId === params.baseId ? { ...p, status: 'checked_in', checkedInAt: '2026-09-05T10:45:00Z' } : p))
      acceptCheckIn()
      return HttpResponse.json({ checkInId: 'ci-1', baseId: params.baseId, checkedInAt: '2026-09-05T10:45:00Z' })
    }),
    http.get('/api/player/games/:gameId/data', () => HttpResponse.json({
      gameStatus: 'live', unlockTrigger: 'CHECK_IN',
      bases: [{ id: 'b1', gameId: 'g1', lat: 40.09, lng: -8.87, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, hidden: false, fixedChallengeId: null }, { id: 'b2', gameId: 'g1', lat: 40.091, lng: -8.871, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, hidden: false, fixedChallengeId: null }],
      challenges: [
        { id: 'c1', gameId: 'g1', title: 'The old mill', description: 'Count the wheels', content: '<p>How many wheels?</p>', answerType, points: 10 },
        { id: 'c2', gameId: 'g1', title: 'Granite boulder', description: 'Team photo', content: '', answerType: 'file', requirePresenceToSubmit: presence, points: 20 },
      ],
      assignments: [{ id: 'a1', gameId: 'g1', baseId: 'b1', challengeId: 'c1', teamId: null }, { id: 'a2', gameId: 'g1', baseId: 'b2', challengeId: 'c2', teamId: null }],
      progress,
    })),
    http.get('/api/games/:gameId/snapshot', () => HttpResponse.json({
      stateVersion: 1, serverTime: '2026-09-05T10:30:00Z', game: { id: 'g1', name: 'Serra da Estrela', status: gameStatus }, team: { id: 'team1', name: 'Falcons', memberCount: 4 }, progress, submissions: [], uploadSessions: [],
    })),
  )
  return checkedIn
}

describe('BaseScreen', () => {
  it('checks in straight from a tag tap and shows the challenge', { timeout: 15_000 }, async () => {
    const checkedIn = progressOverride([NOT_VISITED])
    await renderPlayer(<BaseScreen />, { route: '/base/b1?token=secret', path: '/base/:baseId' })
    await waitFor(() => checkedIn, { timeout: 10_000 })
    await waitFor(() => expect(getArrivalNotices()).toMatchObject([{ baseId: 'b1', title: 'The old mill', state: 'synced' }]))
    // The snapshot refetch re-renders the challenge content; re-query rather than hold a node.
    await waitFor(() => expect(screen.getByText('How many wheels?')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText(/^Checked in \d/)).toBeInTheDocument())
  })

  it('rejects a foreign tag with the server reason', async () => {
    progressOverride([NOT_VISITED])
    await renderPlayer(<BaseScreen />, { route: '/base/b1?token=wrong', path: '/base/:baseId' })
    // The server code is translated for the player rather than echoed.
    expect(await screen.findByRole('status')).toHaveTextContent("That code doesn't belong to this base.")
    expect(screen.queryByText('How many wheels?')).not.toBeInTheDocument()
  })

  it('shows the verdict, feedback and unlocked information after a text answer', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }])
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.type(await screen.findByLabelText('Your answer'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Try this one again')
    expect(screen.getByRole('figure')).toHaveTextContent('From the organizerCount only the wheels inside the circle.')
    expect(screen.getByText('Count only the wheels inside the circle.')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Your answer'))
    await userEvent.type(screen.getByLabelText('Your answer'), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() => expect(screen.getByTestId('player-submission-status')).toHaveTextContent('Correct'))
  })

  it('celebrates a correct answer with the unlocked information', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }])
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.type(await screen.findByLabelText('Your answer'), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Correct')
    expect(screen.getByText('You unlocked this')).toBeInTheDocument()
    expect(screen.getByText('Well done, the mill dates from 1850.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to map' })).toHaveAttribute('href', '/map')
  })

  it('sends a photo answer through the media service and reports it as pending', { timeout: 15_000 }, async () => {
    progressOverride([{ ...NOT_VISITED, baseId: 'b2', challengeTitle: 'Granite boulder', challengeId: 'c2', status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }])
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b2', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-media-answer')).toBeInTheDocument()
    expect(screen.getByTestId('player-media-camera-btn')).toBeInTheDocument()
    expect(screen.getByTestId('player-media-submit-btn')).toBeDisabled()
    const enqueue = vi.spyOn(services.media, 'enqueueSubmission')
    // Bypass the OS chooser: hand the component a file the way pickMedia would.
    const file = new File(['abc'], 'team.jpg', { type: 'image/jpeg' })
    const libraryBtn = screen.getByTestId('player-media-library-btn')
    const mediaModule = await import('@/platform/media')
    vi.spyOn(mediaModule, 'pickMedia').mockResolvedValueOnce([file])
    await userEvent.click(libraryBtn)
    expect(await screen.findByText('1 of 5 selected')).toBeInTheDocument()
    await userEvent.click(screen.getByTestId('player-media-submit-btn'))
    expect(await screen.findByTestId('player-submission-status', {}, { timeout: 8000 })).toHaveTextContent('Answer sent')
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ baseId: 'b2', challengeId: 'c2', files: [file] }))
  })

  it('keeps a queued answer on the phone when the network is gone', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }])
    server.use(http.post('/api/player/games/:gameId/submissions', () => HttpResponse.error()))
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.type(await screen.findByLabelText('Your answer'), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Saved offline')
    await waitFor(async () => expect(await services.queue.pendingCount()).toBe(1))
  })

  it('says an answer is being sent, not saved offline, while the phone has a connection', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }])
    let respond = () => {}
    const answered = new Promise<void>((resolve) => { respond = resolve })
    server.use(http.post('/api/player/games/:gameId/submissions', async ({ request }) => {
      const answer = await request.json() as object
      await answered
      return HttpResponse.json({ ...answer, id: 's', teamId: 'team1', status: 'pending', submittedAt: '2026-09-05T10:01:00Z' })
    }))
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.type(await screen.findByLabelText('Your answer'), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Sending your answer')
    expect(screen.queryByText('Saved offline')).not.toBeInTheDocument()
    respond()
    await waitFor(() => expect(screen.getByTestId('player-submission-status')).toHaveTextContent('Answer sent'))
  })

  it('blocks answering while the game is not live', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }], 'ended')
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-game-not-live')).toHaveTextContent("The game isn't running")
    expect(screen.queryByLabelText('Your answer')).not.toBeInTheDocument()
  })

  it('does not auto-submit check-in-only challenges in an ended game', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in' }], 'ended', 'none')
    const submitted = vi.fn()
    server.use(http.post('/api/player/games/:gameId/submissions', () => { submitted(); return HttpResponse.json({ id: 's', status: 'correct' }) }))
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await screen.findByTestId('player-game-not-live')
    expect(submitted).not.toHaveBeenCalled()
  })

  it('offers recovery for an already checked-in live legacy base without submitting on mount', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }], 'live', 'none')
    const submitted = vi.fn()
    server.use(http.post('/api/player/games/:gameId/submissions', () => { submitted(); return HttpResponse.json({ id: 's', baseId: 'b1', challengeId: 'c1', teamId: 'team1', status: 'approved', submittedAt: '2026-09-05T10:01:00Z' }) }))
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    const recovery = await screen.findByRole('button', { name: 'Mark as done' })
    expect(submitted).not.toHaveBeenCalled()
    await userEvent.click(recovery)
    await waitFor(() => expect(submitted).toHaveBeenCalledOnce())
  })

  it('updates a queued result when the server snapshot confirms completion', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in' }])
    const { services, queryClient } = await renderPlayer(<BaseScreen />, {
      route: '/base/b1', path: '/base/:baseId',
      pending: [{ type: 'submission', id: 'q', gameId: 'g1', baseId: 'b1', challengeId: 'c1', answer: '7', createdAt: '', state: 'pending', attempts: 1, nextAttemptAt: Date.now() + 60_000 }],
    })
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Saved offline')
    await act(async () => {
      await services.queue.discard('q')
      queryClient.setQueryData(['snapshot', 'g1', 'p1'], {
        game: { id: 'g1', status: 'live' }, progress: [{ ...NOT_VISITED, status: 'completed' }],
        submissions: [{ id: 's', baseId: 'b1', status: 'approved' }], uploadSessions: [],
      })
    })
    await waitFor(() => expect(screen.getByTestId('player-submission-status')).toHaveTextContent('Accepted'))
    expect(screen.queryByText('Saved offline')).not.toBeInTheDocument()
  })

  it('clears the previous base result on direct base-to-base navigation', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in' }, { ...NOT_VISITED, baseId: 'b2', status: 'checked_in', challengeId: 'c2', challengeTitle: 'Granite boulder' }])
    function Journey() {
      const navigate = useNavigate()
      return <><button onClick={() => navigate('/base/b2')}>Next base</button><BaseScreen /></>
    }
    await renderPlayer(<Journey />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.type(await screen.findByLabelText('Your answer'), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await screen.findByTestId('player-submission-status')
    await userEvent.click(screen.getByRole('button', { name: 'Next base' }))
    expect(await screen.findByTestId('player-media-answer')).toBeInTheDocument()
    expect(screen.queryByTestId('player-submission-result')).not.toBeInTheDocument()
  })

  it('shows a newer teammate submission instead of this players previous rejection', async () => {
    progressOverride([{ ...NOT_VISITED, status: 'checked_in' }])
    const { queryClient } = await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.type(await screen.findByLabelText('Your answer'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() => expect(screen.getByTestId('player-submission-status')).toHaveTextContent('Try this one again'))
    await act(async () => {
      queryClient.setQueryData(['snapshot', 'g1', 'p1'], {
        game: { id: 'g1', status: 'live' }, progress: [{ ...NOT_VISITED, status: 'completed' }],
        submissions: [{ id: 'teammate', baseId: 'b1', status: 'approved', submittedAt: '2099-01-01T00:00:00Z' }], uploadSessions: [],
      })
    })
    await waitFor(() => expect(screen.getByTestId('player-submission-status')).toHaveTextContent('Accepted'))
    expect(screen.queryByText(/Count only/)).not.toBeInTheDocument()
  })

  it('requires the correct base tag before queuing presence-bound photos', async () => {
    progressOverride([{ ...NOT_VISITED, baseId: 'b2', challengeId: 'c2', status: 'checked_in' }], 'live', 'text', true)
    const platform = await import('@/platform')
    vi.spyOn(platform, 'isNative').mockReturnValue(true)
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b2', path: '/base/:baseId' })
    await screen.findByTestId('player-media-answer')
    const nfc = await import('@/platform/nfc')
    const scan = vi.spyOn(nfc, 'scanTag').mockResolvedValue({ tag: { baseId: 'wrong', token: 't' }, raw: { id: null, url: null, records: [] } })
    vi.spyOn(await import('@/platform/media'), 'pickMedia').mockResolvedValueOnce([new File(['abc'], 'photo.jpg', { type: 'image/jpeg' })])
    const enqueue = vi.spyOn(services.media, 'enqueueSubmission')
    await userEvent.click(screen.getByTestId('player-media-library-btn'))
    await screen.findByText('1 of 5 selected')
    await userEvent.click(screen.getByTestId('player-media-submit-btn'))
    await waitFor(() => expect(scan).toHaveBeenCalled())
    expect(enqueue).not.toHaveBeenCalled()
  })
})


describe('BaseScreen ordered route', () => {
  it('keeps a physical scan while completed disk progress is replaced after a reset', async () => {
    const key = 'snapshot:p1:g1'
    const { cache } = await memoryPlatform()
    const load = vi.spyOn(platform.gameCache, 'load').mockImplementation(cache.load)
    const save = vi.spyOn(platform.gameCache, 'save').mockImplementation(cache.save)
    const snapshot = { stateVersion: 1, game: { id: 'g1', status: 'live' }, team: { id: 'team1' }, progress: [{ ...NOT_VISITED, status: 'completed', checkedInAt: '2026-09-05T10:00:00Z' }], submissions: [], uploadSessions: [] }
    await platform.gameCache.save(key, 1, snapshot)
    let refresh!: () => void
    const hold = new Promise<void>(resolve => { refresh = resolve })
    const posted = vi.fn()
    server.use(http.get('/api/games/g1/snapshot', async () => { await hold; return HttpResponse.json({ ...snapshot, stateVersion: 2, progress: [NOT_VISITED] }) }),
      http.post('/api/player/games/g1/bases/b1/check-in', () => { posted(); return HttpResponse.json({ checkInId: 'ci', baseId: 'b1', checkedInAt: '2026-12-04T12:00:00Z' }) }))
    try {
      const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b1?token=fresh', path: '/base/:baseId' })
      await screen.findByText('Checking the route for your scan…')
      expect(await services.queue.list()).toMatchObject([{ proof: { token: 'fresh' } }])
      await act(async () => refresh())
      await waitFor(() => expect(posted).toHaveBeenCalledTimes(1))
    } finally { refresh(); load.mockRestore(); save.mockRestore() }
  })
  it('captures a direct tag while the initial game snapshot is still loading', async () => {
    let release!: () => void
    const hold = new Promise<void>(resolve => { release = resolve })
    server.use(http.get('/api/games/g1/snapshot', async () => { await hold; return HttpResponse.error() }))
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b1?token=early', path: '/base/:baseId' })
    try {
      await waitFor(async () => expect(await services.queue.list()).toMatchObject([{ playerId: 'p1', lastErrorCode: 'ROUTE_VALIDATING', proof: { token: 'early' } }]))
      expect(screen.queryByRole('button', { name: 'Discard' })).not.toBeInTheDocument()
      expect((await services.queue.sync()).outcomes).toEqual([])
    } finally { release() }
  })
  it('preserves a blue scan when red has an independent provisional visit', async () => {
    const routes = ['red', 'blue'].map(stageId => ({ stageId, enforceBaseOrder: true, nextRequiredBaseNumber: stageId === 'red' ? 1 : 2 }))
    const progress = [ { ...NOT_VISITED, stageId: 'red', sequenceNumber: 1 }, { ...NOT_VISITED, baseId: 'blue1', stageId: 'blue', sequenceNumber: 1, checkedInAt: '2026-09-05T10:00:00Z' }, { ...NOT_VISITED, baseId: 'b2', stageId: 'blue', sequenceNumber: 2 } ]
    progressOverride(progress)
    server.use(http.get('/api/games/g1/snapshot', () => HttpResponse.json({ stateVersion: 1, game: { id: 'g1', status: 'live', routes }, progress, submissions: [], uploadSessions: [] })),
      http.post('/api/player/games/g1/bases/b2/check-in', () => HttpResponse.error()))
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b2?token=blue', path: '/base/:baseId', pending: [{ type: 'check_in', id: 'red-proof', gameId: 'g1', baseId: 'b1', proof: { type: 'nfc', token: 'red' }, state: 'pending', nextAttemptAt: Date.now() + 59_000, attempts: 1, createdAt: '' }] })
    await waitFor(async () => expect(await services.queue.list()).toContainEqual(expect.objectContaining({ baseId: 'b2', prerequisiteCheckInIds: [], state: 'pending' })))
    await act(async () => services.queue.discard('red-proof'))
    expect(await services.queue.list()).toMatchObject([{ baseId: 'b2', state: 'pending' }])
  })
  it('owns the proof before waiting on a route refresh or a slow check-in', async () => {
    const progress = [{ ...NOT_VISITED, sequenceNumber: 1 }]
    progressOverride(progress)
    let finish!: () => void, reads = 0
    const hold = new Promise<void>(resolve => { finish = resolve })
    server.use(http.get('/api/games/g1/snapshot', async () => {
      if (++reads > 1) await hold
      return HttpResponse.json({ stateVersion: 1, game: { id: 'g1', status: 'live', enforceBaseOrder: true, nextRequiredBaseNumber: 1 }, progress, submissions: [], uploadSessions: [] })
    }), http.post('/api/player/games/g1/bases/b1/check-in', async () => { await hold; return HttpResponse.error() }))
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b1?token=visit', path: '/base/:baseId' })
    try {
      await waitFor(async () => expect(await services.queue.list()).toMatchObject([{ playerId: 'p1', proof: { token: 'visit' } }]))
    } finally { finish() }
  })
  function orderedProgress(progress: Array<Record<string, unknown>>, nextRequiredBaseNumber: number | null) {
    progressOverride(progress)
    server.use(http.get('/api/games/:gameId/snapshot', () => HttpResponse.json({
      stateVersion: 1, serverTime: '2026-09-05T10:30:00Z',
      game: { id: 'g1', name: 'Serra da Estrela', status: 'live', enforceBaseOrder: true, nextRequiredBaseNumber },
      team: { id: 'team1', name: 'Falcons', memberCount: 4 }, progress, submissions: [], uploadSessions: [],
    })))
  }

  it('rejects a premature scan without queuing and links only to the visible missing base', async () => {
    orderedProgress([{ ...NOT_VISITED, sequenceNumber: 1 }, { ...NOT_VISITED, baseId: 'b2', sequenceNumber: 2 }], 1)
    const sent = vi.fn()
    server.use(http.post('/api/player/games/:gameId/bases/:baseId/check-in', () => { sent(); return HttpResponse.json({}) }))
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b2?token=proof', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-base-route')).toHaveTextContent('Visit Base 1 first')
    expect(screen.getByRole('link', { name: 'Show Base 1' })).toHaveAttribute('href', '/base/b1')
    await screen.findByText('Visit the required base, then return and scan this tag again.')
    expect(sent).not.toHaveBeenCalled()
    await waitFor(async () => expect(await services.queue.list()).toEqual([]))
  })

  it('never links or discloses a hidden missing base', async () => {
    orderedProgress([{ ...NOT_VISITED, baseId: 'b2', sequenceNumber: 2 }], 1)
    await renderPlayer(<BaseScreen />, { route: '/base/b2?token=proof', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-base-route')).toHaveTextContent('Visit Base 1 first')
    expect(screen.queryByRole('link', { name: 'Show Base 1' })).not.toBeInTheDocument()
  })

  it('does not link to a different stage when the required base is hidden', async () => {
    const progress = [{ ...NOT_VISITED, stageId: 'red', sequenceNumber: 1 }, { ...NOT_VISITED, baseId: 'b2', stageId: 'blue', sequenceNumber: 2 }]
    progressOverride(progress)
    const routes = ['red', 'blue'].map(stageId => ({ stageId, enforceBaseOrder: true, nextRequiredBaseNumber: 1 }))
    server.use(http.get('/api/games/g1/snapshot', () => HttpResponse.json({ stateVersion: 1, game: { id: 'g1', status: 'live', routes }, progress, submissions: [], uploadSessions: [] })))
    await renderPlayer(<BaseScreen />, { route: '/base/b2', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-base-route')).toHaveTextContent('Visit Base 1 first')
    expect(screen.queryByRole('link', { name: 'Show Base 1' })).not.toBeInTheDocument()
  })

  it('renders server refusal with the missing base number and disables retrying the tag proof', async () => {
    orderedProgress([{ ...NOT_VISITED, sequenceNumber: 1 }, { ...NOT_VISITED, baseId: 'b2', sequenceNumber: 2 }], 2)
    server.use(http.post('/api/player/games/:gameId/bases/:baseId/check-in', () => HttpResponse.json({
      code: 'PREVIOUS_BASE_REQUIRED', message: 'Out of order', errors: { nextRequiredBaseNumber: '1' },
    }, { status: 400 })))
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b2?token=proof', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-base-route')).toHaveTextContent('Visit Base 1 first')
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    await waitFor(async () => expect((await services.queue.list())[0]).toMatchObject({ state: 'failed', lastErrorDetails: { nextRequiredBaseNumber: '1' } }))
  })
})

it('accepts a fresh scan of the same tag after a teammate visits the missing base', async () => {
  let next = 1
  const progress = [{ ...NOT_VISITED, sequenceNumber: 1 }, { ...NOT_VISITED, baseId: 'b2', sequenceNumber: 2 }]
  progressOverride(progress)
  server.use(http.get('/api/games/:gameId/snapshot', () => HttpResponse.json({
    stateVersion: 1, game: { id: 'g1', status: 'live', enforceBaseOrder: true, nextRequiredBaseNumber: next },
    progress, submissions: [], uploadSessions: [],
  })))
  function Journey() {
    const navigate = useNavigate()
    return <><button onClick={() => { next = 2; navigate('/base/b2?token=proof') }}>Scan again</button><BaseScreen /></>
  }
  await renderPlayer(<Journey />, { route: '/base/b2?token=proof', path: '/base/:baseId' })
  await screen.findByText('Visit the required base, then return and scan this tag again.')
  await userEvent.click(screen.getByRole('button', { name: 'Scan again' }))
  await waitFor(() => expect(getArrivalNotices()).toMatchObject([{ baseId: 'b2', state: 'synced' }]))
})

it('keeps accepted check-in evidence when refreshing the snapshot goes offline', async () => {
  let disconnected = false
  progressOverride([{ ...NOT_VISITED, sequenceNumber: 1 }, { ...NOT_VISITED, baseId: 'b2', sequenceNumber: 2 }])
  server.use(
    http.get('/api/games/:gameId/snapshot', () => disconnected ? HttpResponse.error() : HttpResponse.json({
      stateVersion: 1, game: { id: 'g1', status: 'live', enforceBaseOrder: true, nextRequiredBaseNumber: 1 },
      progress: [{ ...NOT_VISITED, sequenceNumber: 1 }, { ...NOT_VISITED, baseId: 'b2', sequenceNumber: 2 }], submissions: [], uploadSessions: [],
    })),
    http.post('/api/player/games/:gameId/bases/:baseId/check-in', ({ params }) => {
      if (disconnected) return HttpResponse.error()
      disconnected = true
      return HttpResponse.json({ checkInId: 'ci', baseId: params.baseId, checkedInAt: '2026-09-05T10:45:00Z' })
    }),
  )
  function Journey() {
    const navigate = useNavigate()
    return <><button onClick={() => navigate('/base/b2?token=proof2')}>Scan next</button><BaseScreen /></>
  }
  const { services } = await renderPlayer(<Journey />, { route: '/base/b1?token=proof1', path: '/base/:baseId' })
  await waitFor(() => expect(getArrivalNotices()).toMatchObject([{ baseId: 'b1', state: 'synced' }]))
  await userEvent.click(screen.getByRole('button', { name: 'Scan next' }))
  await waitFor(async () => expect(await services.queue.list()).toMatchObject([{ type: 'check_in', baseId: 'b2', state: 'pending' }]))
  expect(screen.queryByText('Visit Base 1 first')).not.toBeInTheDocument()
})

it('allows a fresh route check-in even when its answer is already queued', async () => {
  progressOverride([{ ...NOT_VISITED, sequenceNumber: 1 }])
  server.use(http.get('/api/games/:gameId/snapshot', () => HttpResponse.json({
    stateVersion: 1, game: { id: 'g1', status: 'live', enforceBaseOrder: true, nextRequiredBaseNumber: 1 },
    progress: [{ ...NOT_VISITED, sequenceNumber: 1 }], submissions: [], uploadSessions: [],
  })))
  const { services } = await renderPlayer(<BaseScreen />, {
    route: '/base/b1?token=proof', path: '/base/:baseId',
    pending: [
      { type: 'check_in', id: 'failed', gameId: 'g1', baseId: 'b1', proof: { type: 'nfc', token: 'old' }, createdAt: '', state: 'failed', attempts: 1, nextAttemptAt: 0, lastErrorCode: 'PREVIOUS_CHECK_IN_FAILED' },
      { type: 'submission', id: 'answer', gameId: 'g1', baseId: 'b1', challengeId: 'c1', answer: '7', createdAt: '', state: 'pending', attempts: 0, nextAttemptAt: Date.now() + 60_000 },
    ],
  })
  await waitFor(() => expect(getArrivalNotices()).toMatchObject([{ baseId: 'b1', state: 'synced' }]))
  expect((await services.queue.list()).filter((a) => a.type === 'check_in')).toEqual([])
})

describe('BaseScreen check-in methods', () => {
  // The services provider starts the player runtime, which owns the real watch;
  // jsdom has no geolocation, so keep that watch inert here.
  beforeEach(() => {
    vi.spyOn(geolocation, 'watchLocation').mockResolvedValue(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  /** Same stateful fixture as above, with the method fields the player DTO now carries. */
  function methodOverride(method: 'NFC' | 'QR' | 'LOCATION', baseId = 'b1') {
    const progress = [{ ...NOT_VISITED, baseId, checkInMethod: method, checkInRadiusM: 20 }]
    server.use(
      http.get('/api/player/games/:gameId/data', () => HttpResponse.json({
        gameStatus: 'live', unlockTrigger: 'CHECK_IN',
        bases: [{ id: baseId, gameId: 'g1', lat: 40.09, lng: -8.87, nfcLinked: method === 'NFC', hidden: false, fixedChallengeId: null, checkInMethod: method, checkInRadiusM: 20 }],
        challenges: [{ id: 'c1', gameId: 'g1', title: 'The old mill', description: 'Count the wheels', content: '<p>How many wheels?</p>', answerType: 'text', points: 10 }],
        assignments: [{ id: 'a1', gameId: 'g1', baseId, challengeId: 'c1', teamId: null }],
        progress,
      })),
      http.get('/api/games/:gameId/snapshot', () => HttpResponse.json({
        stateVersion: 1, serverTime: '2026-09-05T10:30:00Z', game: { id: 'g1', name: 'Serra da Estrela', status: 'live' },
        team: { id: 'team1', name: 'Falcons', memberCount: 4 }, progress, submissions: [], uploadSessions: [],
      })),
    )
  }

  const QR_BASE = '00000000-0000-4000-8000-0000000000b1'

  it('sends a qr proof for the scanned code at a QR base', async () => {
    methodOverride('QR', QR_BASE)
    const bodies: Array<Record<string, unknown>> = []
    server.use(http.post('/api/player/games/:gameId/bases/:baseId/check-in', async ({ params, request }) => {
      bodies.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json({ checkInId: 'ci-qr', baseId: params.baseId, checkedInAt: '2026-09-05T10:45:00Z' })
    }))
    vi.spyOn(platform, 'isNative').mockReturnValue(true)
    const qr = await import('@/platform/qr')
    vi.spyOn(qr, 'scanQr').mockResolvedValue(`https://pointfinder.pt/tag/${QR_BASE}?t=code1`)
    await renderPlayer(<BaseScreen />, { route: `/base/${QR_BASE}`, path: '/base/:baseId' })

    await userEvent.click(await screen.findByTestId('player-scan-qr-btn'))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ method: 'qr', token: 'code1' })
  })

  it('refuses a code printed for another base', async () => {
    methodOverride('QR', QR_BASE)
    const sent = vi.fn()
    server.use(http.post('/api/player/games/:gameId/bases/:baseId/check-in', () => { sent(); return HttpResponse.json({}) }))
    vi.spyOn(platform, 'isNative').mockReturnValue(true)
    const qr = await import('@/platform/qr')
    vi.spyOn(qr, 'scanQr').mockResolvedValue('https://pointfinder.pt/tag/00000000-0000-4000-8000-0000000000b9?t=other')
    await renderPlayer(<BaseScreen />, { route: `/base/${QR_BASE}`, path: '/base/:baseId' })

    await userEvent.click(await screen.findByTestId('player-scan-qr-btn'))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('That code belongs to a different base.'))
    expect(sent).not.toHaveBeenCalled()
  })

  it('shows the live location panel instead of a tag button at a location base', async () => {
    methodOverride('LOCATION')
    vi.spyOn(platform, 'isNative').mockReturnValue(true)
    const { useLocationStore } = await import('@/app/player/locationStore')
    useLocationStore.setState({ fix: { lat: 40.098, lng: -8.87, accuracy: 8, capturedAt: Date.now() }, heading: null, status: 'watching', claimable: {}, dwell: {} })
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })

    expect(await screen.findByTestId('player-location-panel')).toHaveTextContent(/About \d+ m away/)
    expect(screen.queryByTestId('player-tap-nfc-btn')).not.toBeInTheDocument()
    expect(screen.queryByTestId('player-scan-qr-btn')).not.toBeInTheDocument()
  })

  it('sends a claimed geo proof with the dwell buffer when the player says they are here', async () => {
    methodOverride('LOCATION')
    const bodies: Array<Record<string, unknown>> = []
    server.use(http.post('/api/player/games/:gameId/bases/:baseId/check-in', async ({ params, request }) => {
      bodies.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json({ checkInId: 'ci-claim', baseId: params.baseId, checkedInAt: '2026-09-05T10:45:00Z' })
    }))
    vi.spyOn(platform, 'isNative').mockReturnValue(true)
    const { useLocationStore } = await import('@/app/player/locationStore')
    const dwell = [
      { lat: 40.0903, lng: -8.87, accuracy: 80, capturedAt: 1_700_000_000_000 },
      { lat: 40.0903, lng: -8.87, accuracy: 80, capturedAt: 1_700_000_020_000 },
      { lat: 40.0903, lng: -8.87, accuracy: 80, capturedAt: 1_700_000_040_000 },
      { lat: 40.0903, lng: -8.87, accuracy: 80, capturedAt: 1_700_000_070_000 },
    ]
    useLocationStore.setState({
      fix: { lat: 40.0903, lng: -8.87, accuracy: 80, capturedAt: 1_700_000_070_000 },
      heading: null, status: 'watching', claimable: { b1: true }, dwell: { b1: dwell },
    })
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })

    await userEvent.click(await screen.findByTestId('player-im-here-btn'))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toMatchObject({ method: 'geo', claimed: true, lat: 40.0903, lng: -8.87, accuracy: 80 })
    expect((bodies[0] as { dwell: unknown[] }).dwell).toHaveLength(4)
  })

  it('keeps the NFC button and its behaviour at an NFC base', async () => {
    methodOverride('NFC')
    const bodies: Array<Record<string, unknown>> = []
    server.use(http.post('/api/player/games/:gameId/bases/:baseId/check-in', async ({ params, request }) => {
      bodies.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json({ checkInId: 'ci-nfc', baseId: params.baseId, checkedInAt: '2026-09-05T10:45:00Z' })
    }))
    vi.spyOn(platform, 'isNative').mockReturnValue(true)
    vi.spyOn(nfc, 'scanTag').mockResolvedValue({ tag: { baseId: 'b1', token: 'tag1' }, raw: { id: null, url: null, records: [] } } as never)
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })

    await userEvent.click(await screen.findByTestId('player-tap-nfc-btn'))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ method: 'nfc', token: 'tag1' })
  })

  it('uses the base method for a check-in arriving from a scanned link', async () => {
    methodOverride('QR')
    const bodies: Array<Record<string, unknown>> = []
    server.use(http.post('/api/player/games/:gameId/bases/:baseId/check-in', async ({ params, request }) => {
      bodies.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json({ checkInId: 'ci-link', baseId: params.baseId, checkedInAt: '2026-09-05T10:45:00Z' })
    }))
    await renderPlayer(<BaseScreen />, { route: '/base/b1?token=linked', path: '/base/:baseId' })

    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ method: 'qr', token: 'linked' })
  })
})

describe('BaseScreen choice questions', () => {
  const CHECKED_IN = { ...NOT_VISITED, status: 'checked_in', checkedInAt: '2026-09-05T10:00:00Z' }

  function choiceOverride(answerType: 'single_choice' | 'multiple_choice', progress: Array<Record<string, unknown>>, submissions: Array<Record<string, unknown>> = []) {
    const bodies: Array<Record<string, unknown>> = []
    server.use(
      http.get('/api/player/games/:gameId/data', () => HttpResponse.json({
        gameStatus: 'live', unlockTrigger: 'CHECK_IN',
        bases: [{ id: 'b1', gameId: 'g1', lat: 40.09, lng: -8.87, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, hidden: false, fixedChallengeId: null }],
        // Players get ids and texts only: no answer key on the wire.
        challenges: [{ id: 'c1', gameId: 'g1', title: 'The old mill', description: '', content: '<p>Which trees grow by the mill?</p>', answerType, points: 10,
          options: [{ id: 'o-oak', text: 'Oak' }, { id: 'o-pine', text: 'Pine' }, { id: 'o-fir', text: 'Fir' }] }],
        assignments: [{ id: 'a1', gameId: 'g1', baseId: 'b1', challengeId: 'c1', teamId: null }],
        progress,
      })),
      http.get('/api/games/:gameId/snapshot', () => HttpResponse.json({
        stateVersion: 1, serverTime: '2026-09-05T10:30:00Z', game: { id: 'g1', name: 'Serra da Estrela', status: 'live' }, team: { id: 'team1', name: 'Falcons', memberCount: 4 }, progress, submissions, uploadSessions: [],
      })),
      http.post('/api/player/games/:gameId/submissions', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        bodies.push(body)
        const correct = JSON.stringify(body.selectedOptionIds) === JSON.stringify(answerType === 'single_choice' ? ['o-oak'] : ['o-oak', 'o-pine'])
        return HttpResponse.json({ id: 's-choice', teamId: 'team1', challengeId: 'c1', baseId: 'b1', answer: '', status: correct ? 'correct' : 'rejected', submittedAt: '2026-09-05T10:50:00Z' })
      }),
    )
    return bodies
  }

  it('sends the one chosen option of a single-choice question and never a typed answer', async () => {
    const bodies = choiceOverride('single_choice', [CHECKED_IN])
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    expect(await screen.findByText('Choose one answer.')).toBeInTheDocument()
    expect(screen.getByTestId('player-choice-one-attempt')).toHaveTextContent('Your team gets one attempt')
    expect(screen.queryByLabelText('Your answer')).not.toBeInTheDocument()
    const send = screen.getByTestId('player-choice-submit-btn')
    expect(send).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: 'Pine' }))
    await userEvent.click(screen.getByRole('radio', { name: 'Oak' }))
    expect(screen.getByRole('radio', { name: 'Pine' })).not.toBeChecked()
    await userEvent.click(send)
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Correct')
    expect(bodies).toEqual([expect.objectContaining({ baseId: 'b1', challengeId: 'c1', selectedOptionIds: ['o-oak'] })])
  })

  it('closes a multiple-choice question after a wrong answer instead of inviting a retry', async () => {
    const bodies = choiceOverride('multiple_choice', [CHECKED_IN])
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    expect(await screen.findByText('Choose every answer that applies.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Fir' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Oak' }))
    await userEvent.click(screen.getByTestId('player-choice-submit-btn'))
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Not this time')
    expect(screen.getByText(/closed for your team/)).toBeInTheDocument()
    // Sent in the organizer's option order, whatever order they were tapped in.
    expect(bodies[0]).toMatchObject({ selectedOptionIds: ['o-oak', 'o-fir'] })
    expect(screen.queryByTestId('player-choice-answer')).not.toBeInTheDocument()
  })

  it('shows an already answered question as closed when the team comes back', async () => {
    choiceOverride('single_choice', [{ ...CHECKED_IN, status: 'rejected' }], [{ id: 's-old', baseId: 'b1', challengeId: 'c1', status: 'rejected', submittedAt: '2026-09-05T10:40:00Z' }])
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Not this time')
    expect(screen.queryByTestId('player-choice-answer')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Your answer')).not.toBeInTheDocument()
  })

  it('shows the chronologically latest verdict even within the same millisecond', async () => {
    choiceOverride('single_choice', [{ ...CHECKED_IN, status: 'completed' }], [
      { id: 'older', baseId: 'b1', status: 'rejected', submittedAt: '2026-09-05T10:40:00.100Z' },
      { id: 'newer', baseId: 'b1', status: 'correct', submittedAt: '2026-09-05T10:40:00.100001Z' },
    ])
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Correct')
  })

  it('explains in the player’s language that a teammate already answered', async () => {
    choiceOverride('single_choice', [CHECKED_IN])
    server.use(http.post('/api/player/games/:gameId/submissions', () => HttpResponse.json(
      { status: 400, message: 'This team already answered this challenge', code: 'CHOICE_ALREADY_ANSWERED' }, { status: 400 })))
    await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.click(await screen.findByRole('radio', { name: 'Oak' }))
    await userEvent.click(screen.getByTestId('player-choice-submit-btn'))
    await waitFor(() => expect(screen.getAllByText('Your team already answered this one.').length).toBeGreaterThan(0))
    expect(screen.queryByText('This team already answered this challenge')).not.toBeInTheDocument()
  })

  it('queues a choice answer offline with its selection', async () => {
    choiceOverride('single_choice', [CHECKED_IN])
    server.use(http.post('/api/player/games/:gameId/submissions', () => HttpResponse.error()))
    const { services } = await renderPlayer(<BaseScreen />, { route: '/base/b1', path: '/base/:baseId' })
    await userEvent.click(await screen.findByRole('radio', { name: 'Pine' }))
    await userEvent.click(screen.getByTestId('player-choice-submit-btn'))
    expect(await screen.findByTestId('player-submission-status')).toHaveTextContent('Saved offline')
    await waitFor(async () => expect(await services.queue.list()).toEqual([expect.objectContaining({ type: 'submission', selectedOptionIds: ['o-pine'] })]))
  })
})

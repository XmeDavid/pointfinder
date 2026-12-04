import 'fake-indexeddb/auto'
import { beforeEach, expect, it } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { gameCache } from '@/platform'
import { playerFixtures } from '@/test/msw/handlers/player'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createServices } from '@/app/player/client'
import { ServicesProvider } from '@/app/player/services'
import { memoryPlatform } from './test/renderPlayer'
import { usePlayerGame } from './usePlayerGame'

const reset = { stateVersion: 54, game: { id: 'g1', status: 'live' }, team: { id: 'team1' },
  progress: [{ ...playerFixtures.progress[0], status: 'not_visited', checkedInAt: null, submissionStatus: null }], submissions: [], uploadSessions: [] }

function openGame(services: Awaited<ReturnType<typeof createServices>>) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderHook(usePlayerGame, { wrapper: ({ children }: { children: ReactNode }) =>
    <QueryClientProvider client={queries}><ServicesProvider services={services}>{children}</ServicesProvider></QueryClientProvider> })
}

beforeEach(() => gameCache.clear('snapshot:p1:g1'))

it('does not retain a logbook after access to its snapshot is revoked', async () => {
  const services = await createServices(await memoryPlatform())
  const game = openGame(services)
  await waitFor(() => expect(game.result.current.logbook?.entries.length).toBeGreaterThan(0))
  server.use(http.get('/api/games/g1/snapshot', () => new HttpResponse(null, { status: 403 })))
  await act(async () => game.result.current.refetch())
  await waitFor(() => expect(game.result.current.error).toMatchObject({ status: 403 }))
  expect(game.result.current.logbook).toBeNull()
  expect(await gameCache.load('snapshot:p1:g1')).toBeNull()
  server.use(http.get('/api/games/g1/snapshot', () => new HttpResponse(null, { status: 503 })))
  await act(async () => game.result.current.refetch())
  await waitFor(() => expect(game.result.current.error).toMatchObject({ status: 503 }))
  expect(game.result.current.logbook).toBeNull()
})

it.each(['offline', 'gateway'])('opens the durable logbook during a %s outage', async mode => {
  const services = await createServices(await memoryPlatform())
  const first = openGame(services)
  await waitFor(() => expect(first.result.current.logbook?.entries.length).toBeGreaterThan(0))
  first.unmount()
  server.use(http.get('/api/games/g1/snapshot', () => new HttpResponse(null, { status: 503 })))
  if (mode === 'offline') onlineManager.setOnline(false)
  try {
    const reopened = openGame(services)
    await waitFor(() => expect(reopened.result.current.logbook?.entries.length).toBeGreaterThan(0))
    expect(reopened.result.current.fromCache).toBe(true)
  } finally { onlineManager.setOnline(true) }
})

it('returns the newer cached reset to a reader whose older response arrives last', async () => {
  const platform = await memoryPlatform()
  let started!: () => void, release!: () => void
  const requested = new Promise<void>(resolve => { started = resolve })
  const delay = new Promise<void>(resolve => { release = resolve })
  let reads = 0
  server.use(http.get('/api/games/g1/snapshot', async () => {
    if (++reads !== 1) return HttpResponse.json(reset)
    started(); await delay; return HttpResponse.json({ ...reset, stateVersion: 10 })
  }))
  const slow = openGame(await createServices(platform))
  await requested
  const other = await createServices(platform)
  await other.queue.enqueueSubmission({ id: 'during', gameId: 'g1', baseId: 'b1', challengeId: 'c1', answer: '7' })
  await other.queue.sync()
  const fast = openGame(other)
  await waitFor(() => expect(fast.result.current.snapshot?.submissions).toEqual([]))
  release()
  await waitFor(() => expect(slow.result.current.snapshot?.stateVersion).toBe(reset.stateVersion))
  expect(await gameCache.load('snapshot:p1:g1')).toMatchObject({ snapshot: reset })
  slow.unmount(); fast.unmount()
  server.use(http.get('/api/games/g1/snapshot', () => HttpResponse.error()))
  const reopened = openGame(await createServices(platform))
  await waitFor(() => expect(reopened.result.current.snapshot?.submissions).toEqual([]))
  expect(reopened.result.current.snapshot?.stateVersion).toBe(reset.stateVersion)
})

it('restores a background submission receipt over a stale snapshot on reopening', async () => {
  const platform = await memoryPlatform()
  const background = await createServices(platform)
  await background.queue.enqueueSubmission({ id: 'original', gameId: 'g1', baseId: 'b1', challengeId: 'c1', answer: '7' })
  expect((await background.queue.sync()).outcomes[0].result).toBe('synced')
  const reopened = await createServices(platform)
  await gameCache.save('snapshot:p1:g1', 1, { ...reset, stateVersion: 1 })
  server.use(http.get('/api/games/g1/snapshot', () => HttpResponse.error()))
  const { result } = openGame(reopened)
  await waitFor(() => expect(result.current.snapshot?.submissions).toMatchObject([{ id: 'sub-original', status: 'correct' }]))
  expect(result.current.logbook?.entries.find(entry => entry.baseId === 'b1')).toMatchObject({ view: { effectiveStatus: 'completed', pendingSync: false } })
  expect(result.current.pending).toEqual([])
})

it.each(['reset', 'outside the latest 100'])('uses the first authoritative snapshot after acknowledgement: %s', async scenario => {
  const platform = await memoryPlatform()
  const background = await createServices(platform)
  await background.queue.enqueueCheckIn({ id: 'visit', gameId: 'g1', baseId: 'b1', proof: { type: 'nfc', token: 'tag' } })
  await background.queue.enqueueSubmission({ id: 'original', gameId: 'g1', baseId: 'b1', challengeId: 'c1', answer: '7' })
  expect((await background.queue.sync()).outcomes.map(outcome => outcome.result)).toEqual(['synced', 'synced'])
  const snapshot = scenario === 'reset' ? reset : { ...reset,
    progress: [{ ...playerFixtures.progress[0], status: 'rejected', submissionStatus: 'rejected' }],
    submissions: Array.from({ length: 100 }, (_, index) => ({ id: `other-${index}`, baseId: 'b2' })),
  }
  server.use(http.get('/api/games/g1/snapshot', () => HttpResponse.json(snapshot)))
  const { result } = openGame(await createServices(platform))
  await waitFor(() => expect(result.current.snapshot?.progress).toEqual(snapshot.progress))
  expect(result.current.snapshot?.submissions).toEqual(snapshot.submissions)
})

it('does not retire a receipt acknowledged during an already-started snapshot request', async () => {
  const services = await createServices(await memoryPlatform())
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  let started!: () => void
  const requested = new Promise<void>(resolve => { started = resolve })
  server.use(http.get('/api/games/g1/snapshot', async () => { started(); await hold; return HttpResponse.json(reset) }))
  const { result } = openGame(services)
  await requested
  await act(async () => {
    await services.queue.enqueueSubmission({ id: 'during', gameId: 'g1', baseId: 'b1', challengeId: 'c1', answer: '7' })
    await services.queue.sync()
    release()
  })
  await waitFor(() => expect(result.current.snapshot?.submissions).toMatchObject([{ id: 'sub-during' }]))
})

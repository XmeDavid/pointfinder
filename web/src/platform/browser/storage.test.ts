import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@pointfinder/api'
import { BrowserQueueStore, browserGameCache } from './storage'
import { BrowserTokenStore } from './tokenStore'
import { OfflineQueue, type PendingAction } from '@pointfinder/game-core'
import { playerQueueStore } from '@/app/player/client'

const action: PendingAction = { id: 'durable-action', type: 'submission', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '42', createdAt: '2026-09-05', attempts: 0, nextAttemptAt: 0, state: 'pending' }
describe('browser offline storage', () => {
  it('does not replay a live claim or resurrect a finalized row after lease expiry', async () => {
    let now = 1, release!: () => void, started!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const began = new Promise<void>(resolve => { started = resolve })
    const store = new BrowserQueueStore()
    const first = new OfflineQueue({ store, now: () => now, executor: { checkIn: vi.fn(), submit: async () => { started(); await gate; throw ApiError.network(null) } } })
    const submit = vi.fn().mockResolvedValue({ id: 'server-id', baseId: 'b', challengeId: 'c', answer: '42', teamId: 't', status: 'pending', submittedAt: '2026-12-02T12:00:00Z' })
    const other = new OfflineQueue({ store: new BrowserQueueStore(), now: () => now, executor: { checkIn: vi.fn(), submit } })
    await first.enqueueSubmission({ ...action, id: 'cross-tab' })
    const late = first.sync()
    await began
    await other.sync()
    const beforeExpiry = submit.mock.calls.length
    now += 600_000
    await other.sync()
    release()
    await late
    expect((await store.list()).find(row => row.id === 'cross-tab')).toBeUndefined()
    expect(beforeExpiry).toBe(0)
    expect(submit).toHaveBeenCalledTimes(1)
  })
  it('retains queued actions across store instances and isolates players', async () => {
    const first = playerQueueStore(new BrowserQueueStore(), () => 'alice')
    await first.insert(action)
    const reopened = playerQueueStore(new BrowserQueueStore(), () => 'alice')
    expect(await reopened.list()).toMatchObject([{ ...action, playerId: 'alice' }])
    expect(await playerQueueStore(new BrowserQueueStore(), () => 'bob').list()).toEqual([])
    const unauthenticated = playerQueueStore(new BrowserQueueStore(), () => null)
    expect(await unauthenticated.list()).toEqual([])
    await expect(unauthenticated.insert(action)).rejects.toThrow('player session')
    await reopened.replace((await reopened.list())[0], null)
  })
  it('does not replay another player’s actions when sharing the same device', async () => {
    const store = new BrowserQueueStore()
    await playerQueueStore(store, () => 'alice').insert({ ...action, id: 'alice-action' })
    const queue = new OfflineQueue({ store: playerQueueStore(store, () => 'bob'), executor: {
      checkIn: () => { throw new Error('must not execute') }, submit: () => { throw new Error('must not execute') },
    } })
    expect((await queue.sync()).outcomes).toEqual([])
    expect(await playerQueueStore(store, () => 'alice').list()).toHaveLength(1)
    await store.replace((await store.list())[0], null)
  })
  it('persists snapshots separately by player and game', async () => {
    await browserGameCache.save('snapshot:alice:g', 7, { secret: 'own-team' })
    expect(await browserGameCache.load('snapshot:alice:g')).toMatchObject({ stateVersion: 7, snapshot: { secret: 'own-team' } })
    expect(await browserGameCache.load('snapshot:bob:g')).toBeNull()
    await browserGameCache.clear('snapshot:alice:g')
    expect(await browserGameCache.load('snapshot:alice:g')).toBeNull()
  })
  it('rejects storing browser operator refresh credentials', async () => {
    const store = new BrowserTokenStore()
    await expect(store.save({ kind: 'operator', accessToken: 'access', refreshToken: 'refresh', userId: 'u', userName: 'U', email: 'u@test', role: 'operator' })).rejects.toThrow('HttpOnly')
    expect(localStorage.getItem('pf.auth')).toBeNull()
  })
})

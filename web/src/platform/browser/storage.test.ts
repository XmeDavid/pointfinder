import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@pointfinder/api'
import { BrowserQueueStore, browserGameCache } from './storage'
import { openQuizDraft } from '@/app/player/quizStorage'
import { BrowserTokenStore } from './tokenStore'
import { OfflineQueue, type PendingAction } from '@pointfinder/game-core'
import { playerQueueStore } from '@/app/player/client'

const action: PendingAction = { id: 'durable-action', type: 'submission', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '42', createdAt: '2026-09-05', attempts: 0, nextAttemptAt: 0, state: 'pending' }
describe('browser offline storage', () => {
  it('upgrades existing v2 work and fences old queue writers', async () => {
    const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('pointfinder', 2)
      open.onupgradeneeded = () => { open.result.createObjectStore('queue').add({ ...action, id: 'v2-row' }, 'v2-row') }
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    legacy.onversionchange = () => legacy.close()
    const upgraded = new BrowserQueueStore()
    const [row] = await upgraded.list()
    expect(row.id).toBe('v2-row')
    const oldVersion = await new Promise<string | undefined>(resolve => {
      const open = indexedDB.open('pointfinder', 2)
      open.onerror = () => resolve(open.error?.name)
      open.onsuccess = () => { open.result.close(); resolve(undefined) }
    })
    expect(oldVersion).toBe('VersionError')
    expect(await upgraded.replace(row, null)).toBe(true)
  })
  it('refreshes another tab’s queue observer only with committed owner-scoped records', async () => {
    const writer = playerQueueStore(new BrowserQueueStore(), () => 'observer-owner')
    const reader = new OfflineQueue({ store: playerQueueStore(new BrowserQueueStore(), () => 'observer-owner'), executor: { submit: vi.fn(), checkIn: vi.fn() } })
    const observation = reader.observe('g')
    const off = observation.subscribe(() => {})
    try {
      await vi.waitFor(() => expect(observation.getSnapshot()?.pending).toEqual([]))
      await writer.insert({ ...action, id: 'observer-row' })
      await vi.waitFor(() => expect(observation.getSnapshot()?.pending).toMatchObject([{ id: 'observer-row' }]))
      const [current] = await writer.list()
      expect(await playerQueueStore(new BrowserQueueStore(), () => 'wrong-owner').replace(current, null)).toBe(false)
      expect(await writer.replace(current, null)).toBe(true)
      await vi.waitFor(() => expect(observation.getSnapshot()?.pending).toEqual([]))
    } finally { off() }
  })
  it('does not replay a late scan when another tab discarded its captured prerequisite', async () => {
    const owner = () => 'cross-tab-visit'
    const executor = { submit: vi.fn(), checkIn: vi.fn() }
    const open = () => new OfflineQueue({ store: playerQueueStore(new BrowserQueueStore(), owner), owner, executor })
    const first = open(), second = open()
    const proof = { type: 'nfc' as const, token: 'tag' }
    await first.enqueueCheckIn({ id: 'discard-me', gameId: 'walk', baseId: 'start', proof })
    const captured = (await second.list()).map(row => row.id)
    await first.discard('discard-me')
    await second.enqueueCheckIn({ id: 'late-visit', gameId: 'walk', baseId: 'finish', proof, prerequisiteCheckInIds: captured })
    await open().sync()
    expect(await second.list()).toMatchObject([{ id: 'late-visit', lastErrorCode: 'PREVIOUS_CHECK_IN_FAILED' }])
    expect(executor.checkIn).not.toHaveBeenCalled()
  })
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
  it('shares one draft identity across editors without clearing another final or resurrecting acknowledged picks', async () => {
    const key = 'quiz:slot'
    const [first, twin] = await Promise.all([openQuizDraft(browserGameCache, key), openQuizDraft(browserGameCache, key)])
    expect(twin.id).toBe(first.id)
    const edited = { ...first, picks: { tree: ['oak'] } }
    await browserGameCache.save(key, 0, edited, 'update')
    await browserGameCache.clear(key, 'different-id')
    expect((await browserGameCache.load(key))?.snapshot).toEqual(edited)
    await browserGameCache.clear(key, first.id)
    await expect(browserGameCache.save(key, 0, edited, 'update')).rejects.toThrow()
    expect(await openQuizDraft(browserGameCache, key)).toEqual(first)
  })
  it('persists snapshots separately by player and game', async () => {
    await browserGameCache.save('snapshot:alice:g', 7, { secret: 'own-team' })
    expect(await browserGameCache.save('snapshot:alice:g', 5, { secret: 'stale' })).toEqual({ secret: 'own-team' })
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

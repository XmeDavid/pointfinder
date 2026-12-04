import type { SQLInputValue } from 'node:sqlite'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { OfflineQueue, type LegacySubmission } from '@pointfinder/game-core'
import { ApiError } from '@pointfinder/api'
import { SqliteQueueStore } from './sqliteQueueStore'
import { gameCache } from './gameCache'
import { kv } from './kv'
import { openQuizDraft } from '@/app/player/quizStorage'

const handle = vi.hoisted(() => vi.fn())
vi.mock('./db', () => ({ db: handle }))

function openDatabase() {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')
  const sqlite = new DatabaseSync(':memory:')
  for (const migration of readFileSync(resolve('../mobile/src-tauri/src/db.rs'), 'utf8').matchAll(/sql: "([\s\S]*?)",/g)) sqlite.exec(migration[1])
  const bindings = (params: SQLInputValue[]) => Object.fromEntries(params.map((param, index) => [`$${index + 1}`, param]))
  handle.mockResolvedValue({
    select: async (sql: string, params: SQLInputValue[] = []) => sqlite.prepare(sql).all(bindings(params)),
    execute: async (sql: string, params: SQLInputValue[]) => {
      return { rowsAffected: sqlite.prepare(sql).run(bindings(params)).changes }
    },
  })
  return sqlite
}

it('keeps one draft identity in SQLite, clears only its picks and refuses late writes after cleanup', async () => {
  const sqlite = openDatabase()
  try {
    const key = 'quiz:slot'
    const [first, twin] = await Promise.all([openQuizDraft(gameCache, key), openQuizDraft(gameCache, key)])
    expect(twin.id).toBe(first.id)
    const edited = { ...first, picks: { tree: ['oak'] } }
    await gameCache.save(key, 0, edited, 'update')
    await gameCache.clear(key, 'different-id')
    expect((await gameCache.load(key))?.snapshot).toEqual(edited)
    await gameCache.clear(key, first.id)
    await expect(gameCache.save(key, 0, edited, 'update')).rejects.toThrow()
    expect(await openQuizDraft(gameCache, key)).toEqual(first)
  } finally { sqlite.close() }
})

it('keeps discarded dependencies out of the queue enumerated by an installed client', async () => {
  const sqlite = openDatabase()
  try {
    const store = new SqliteQueueStore()
    const queue = new OfflineQueue({ store, executor: { checkIn: vi.fn(), submit: vi.fn() } })
    await queue.enqueueSubmission({ id: 'answer', gameId: 'walk', baseId: 'first', challengeId: 'c', answer: 'saved' })
    for (const id of ['first', 'second']) {
      await queue.enqueueCheckIn({ id, gameId: 'walk', baseId: id, proof: { type: 'nfc', token: 'tag' } })
      await queue.discard(id)
    }
    expect(sqlite.prepare('SELECT id FROM queue ORDER BY rowid').all()).toEqual([{ id: 'answer' }])
    expect((await store.records('walk')).filter(row => row.state === 'discarded')).toHaveLength(2)
  } finally { sqlite.close() }
})

it('returns and retains the newer native snapshot when a delayed response arrives', async () => {
  const sqlite = openDatabase()
  try {
    await gameCache.save('snapshot:alice:g', 12, { reset: true })
    expect(await gameCache.save('snapshot:alice:g', 10, { reset: false })).toEqual({ reset: true })
    expect(await gameCache.load('snapshot:alice:g')).toMatchObject({ stateVersion: 12, snapshot: { reset: true } })
    expect(await gameCache.load('snapshot:bob:g')).toBeNull()
  } finally { sqlite.close() }
})

it('binds a shared navigation record once and removes only the matching value or expired range', async () => {
  const sqlite = openDatabase()
  try {
    await kv.set('scan:001', 'pending')
    await kv.set('scan:002', 'pending')
    await kv.set('user-setting', 'unchanged')
    const claims = await Promise.all(['alice', 'bobby'].map(owner => kv.compareExchange('scan:002', 'pending', owner)))
    expect(claims.filter(Boolean)).toHaveLength(1)
    await kv.removeRange('scan:', 'scan:002')
    expect(await kv.get('scan:001')).toBeNull()
    expect(await kv.compareExchange('scan:002', 'pending', null)).toBe(false)
    expect(await kv.compareExchange('scan:002', claims[0] ? 'alice' : 'bobby', null)).toBe(true)
    expect(await kv.get('scan:002')).toBeNull()
    expect(await kv.get('user-setting')).toBe('unchanged')
  } finally { sqlite.close() }
})

it('reopens frozen quiz answers, then replaces them with a durable score-free receipt', async () => {
  const sqlite = openDatabase()
  try {
    const quizAttempt = { runId: 'run', revisionId: 'rev', expectedSlotVersion: 1, answers: [{ questionId: 'first', selectedOptionIds: ['oak'] }] }
    const receipt = { runId: 'run', revisionId: 'rev', baseId: 'b', slotVersionUsed: 1, attemptId: 'attempt', outcome: 'failed', duplicate: false, completionSubmissionId: null }
    const executor = { checkIn: vi.fn(), submit: vi.fn(), finalizeQuiz: vi.fn().mockResolvedValue(receipt) }
    const open = () => new OfflineQueue({ store: new SqliteQueueStore(), executor, owner: () => 'alice', teamId: () => 't' })
    await open().enqueueQuiz({ id: 'uuid', baseId: 'b', challengeId: 'host', gameId: 'g', teamId: 't', playerId: 'alice', quizAttempt })
    expect(await open().list()).toMatchObject([{ id: 'uuid', quizAttempt }])
    expect((await open().sync()).outcomes[0].result).toBe('synced')
    const [row] = (await open().view('g')).receipts
    expect(row).toMatchObject({ id: 'uuid', type: 'base_quiz', quizReceipt: receipt })
    expect(row).not.toHaveProperty('quizAttempt')
  } finally { sqlite.close() }
})

it('fences native queue claims, checkpoints and receipt finalization on the shipped SQLite schema', async () => {
  const sqlite = openDatabase()
  try {
    const store = new SqliteQueueStore()
    const input = { id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '' }
    let now = 1, start!: () => void, release!: () => void
    const started = new Promise<void>(resolve => { start = resolve })
    const delay = new Promise<void>(resolve => { release = resolve })
    const first = new OfflineQueue({ store, now: () => now, executor: { checkIn: vi.fn(), submit: async () => { start(); await delay; throw ApiError.network(null) } } })
    const accepted = vi.fn(async (action: LegacySubmission) => ({ id: 'server-id', baseId: action.baseId, challengeId: action.challengeId, answer: action.answer, teamId: 't', status: 'pending' as const, submittedAt: '2026-12-02T00:00:00Z' }))
    const other = new OfflineQueue({ store: new SqliteQueueStore(), now: () => now, executor: { checkIn: vi.fn(), submit: accepted } })
    await first.enqueueSubmission(input)
    await first.enqueueSubmission({ ...input, id: 'a-later' })
    const [original, later] = await store.list()
    expect(original.sequence).toBeLessThan(later.sequence!)
    expect(await store.replace({ ...later, playerId: 'other' }, null)).toBe(false)
    await first.discard(later.id)
    const late = first.sync()
    await started
    expect((await other.sync()).outcomes).toEqual([])
    now += 600_000
    expect((await other.sync()).outcomes).toMatchObject([{ id: 'original', result: 'synced' }])
    await expect(first.updateMedia(original.id, [])).rejects.toThrow('claim')
    release()
    expect((await late).outcomes).toEqual([])
    expect(await store.replace(original, original)).toBe(false)
    expect(await store.list()).toEqual([])
    expect(await new SqliteQueueStore().records()).toMatchObject([{ state: 'acknowledged', id: 'original', submission: { id: 'server-id' } }])
    expect(accepted).toHaveBeenCalledTimes(1)
  } finally { sqlite.close() }
})

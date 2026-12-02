import type { SQLInputValue } from 'node:sqlite'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { OfflineQueue, type PendingSubmission } from '@pointfinder/game-core'
import { ApiError } from '@pointfinder/api'
import { SqliteQueueStore } from './sqliteQueueStore'

const handle = vi.hoisted(() => vi.fn())
vi.mock('./db', () => ({ db: handle }))

it('fences native queue claims, checkpoints and receipt finalization on the shipped SQLite schema', async () => {
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')
  const sqlite = new DatabaseSync(':memory:')
  const migration = readFileSync(resolve('../mobile/src-tauri/src/db.rs'), 'utf8').match(/sql: "([\s\S]*?)",/)
  sqlite.exec(migration![1])
  handle.mockResolvedValue({
    select: async (sql: string) => sqlite.prepare(sql).all(),
    execute: async (sql: string, params: SQLInputValue[]) => {
      const bindings = Object.fromEntries(params.map((param, index) => [`$${index + 1}`, param]))
      return { rowsAffected: sqlite.prepare(sql).run(bindings).changes }
    },
  })
  try {
    const store = new SqliteQueueStore()
    const input = { id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '' }
    let now = 1, start!: () => void, release!: () => void
    const started = new Promise<void>(resolve => { start = resolve })
    const delay = new Promise<void>(resolve => { release = resolve })
    const first = new OfflineQueue({ store, now: () => now, executor: { checkIn: vi.fn(), submit: async () => { start(); await delay; throw ApiError.network(null) } } })
    const accepted = vi.fn(async (action: PendingSubmission) => ({ id: 'server-id', baseId: action.baseId, challengeId: action.challengeId, answer: action.answer, teamId: 't', status: 'pending' as const, submittedAt: '2026-12-02T00:00:00Z' }))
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

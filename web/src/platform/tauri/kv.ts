import { db } from '@/platform/tauri/db'
import type { AtomicSettings } from '../contracts'

/** Small, non-secret settings (language, last opened game). Secrets go to the secure store. */
export const kv: AtomicSettings = {
  async keys(prefix: string): Promise<string[]> {
    const rows = await (await db()).select<{ key: string }[]>('SELECT key FROM kv WHERE key >= $1 AND key < $2', [prefix, prefix + '\uffff'])
    return rows.map(row => row.key)
  },
  async get(key: string): Promise<string | null> {
    const rows = await (await db()).select<{ value: string }[]>('SELECT value FROM kv WHERE key = $1', [key])
    return rows[0]?.value ?? null
  },
  async set(key: string, value: string): Promise<void> {
    await (await db()).execute('INSERT INTO kv (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value])
  },
  async remove(key: string): Promise<void> {
    await (await db()).execute('DELETE FROM kv WHERE key = $1', [key])
  },
  async removeRange(start, endExclusive) {
    await (await db()).execute('DELETE FROM kv WHERE key >= $1 AND key < $2', [start, endExclusive])
  },
  async compareExchange(key, expected, next) {
    const database = await db()
    const result = next === null
      ? await database.execute('DELETE FROM kv WHERE key = $1 AND value = $2', [key, expected])
      : await database.execute('UPDATE kv SET value = $1 WHERE key = $2 AND value = $3', [next, key, expected])
    return result.rowsAffected === 1
  },
}

import { db } from '@/platform/tauri/db'
import type { CacheWriteMode } from '@/platform/contracts'

export interface CachedSnapshot<T> {
  stateVersion: number
  fetchedAt: string
  snapshot: T
}

/** Last server snapshot per game, so the app opens instantly and keeps working offline. */
export const gameCache = {
  async load<T>(gameId: string): Promise<CachedSnapshot<T> | null> {
    const rows = await (await db()).select<{ state_version: number; fetched_at: string; snapshot: string }[]>(
      'SELECT state_version, fetched_at, snapshot FROM game_cache WHERE game_id = $1',
      [gameId],
    )
    const row = rows[0]
    if (!row) return null
    try {
      return { stateVersion: row.state_version, fetchedAt: row.fetched_at, snapshot: JSON.parse(row.snapshot) as T }
    } catch {
      return null
    }
  },

  async save<T>(gameId: string, stateVersion: number, snapshot: T, mode?: CacheWriteMode): Promise<T> {
    const values = [gameId, stateVersion, new Date().toISOString(), JSON.stringify(snapshot)]
    if (mode === 'update') {
      const result = await (await db()).execute('UPDATE game_cache SET state_version=$2, fetched_at=$3, snapshot=$4 WHERE game_id=$1 AND state_version <= $2', values)
      if (!result.rowsAffected) throw new Error('Draft no longer editable')
      return snapshot
    }
    const result = await (await db()).execute(
      `INSERT INTO game_cache (game_id, state_version, fetched_at, snapshot) VALUES ($1, $2, $3, $4)
       ON CONFLICT(game_id) DO ${mode === 'create' ? 'NOTHING' : `UPDATE SET state_version = excluded.state_version, fetched_at = excluded.fetched_at, snapshot = excluded.snapshot
       WHERE excluded.state_version >= game_cache.state_version`}`,
      values,
    )
    if (result.rowsAffected) return snapshot
    const winner = await gameCache.load<T>(gameId)
    if (!winner) throw new Error('Cached value no longer available')
    return winner.snapshot
  },

  async clear(gameId?: string, expectedId?: string): Promise<void> {
    const d = await db()
    if (expectedId !== undefined) await d.execute("DELETE FROM game_cache WHERE game_id = $1 AND json_extract(snapshot, '$.id') = $2", [gameId, expectedId])
    else if (gameId) await d.execute('DELETE FROM game_cache WHERE game_id = $1', [gameId])
    else await d.execute('DELETE FROM game_cache')
  },
}

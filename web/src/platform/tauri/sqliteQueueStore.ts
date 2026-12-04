import { QueueStore, type PendingAction, type QueueRecord } from '@pointfinder/game-core'
import { db } from '@/platform/tauri/db'
import { QueueChanges } from '../queueChanges'

interface Row {
  id: string
  game_id: string
  type: string
  created_at: string
  state: string
  next_attempt_at: number
  payload: string
}

/**
 * Durable offline queue. The indexed columns are what sync needs to pick work;
 * the full action lives in `payload` so the schema never has to chase the TS type.
 */
export class SqliteQueueStore extends QueueStore {
  private readonly changes = new QueueChanges()
  onExternalChange = this.changes.subscribe

  async records(gameId?: string): Promise<QueueRecord[]> {
    const filter = gameId ? 'WHERE game_id = $1' : ''
    const rows = await (await db()).select<Row[]>(`SELECT payload FROM queue ${filter} UNION ALL SELECT payload FROM discarded_visits ${filter}`, gameId ? [gameId] : [])
    return rows.map((row) => JSON.parse(row.payload) as QueueRecord)
  }

  override async list(): Promise<PendingAction[]> {
    const rows = await (await db()).select<Row[]>("SELECT payload FROM queue WHERE state IN ('pending','failed','in_flight') ORDER BY rowid")
    return rows.map(row => JSON.parse(row.payload) as PendingAction)
  }

  async insert(action: PendingAction): Promise<void> {
    await (await db()).execute(
      `INSERT INTO queue (id, game_id, type, created_at, state, next_attempt_at, payload)
       SELECT $1, $2, $3, $4, $5, $6, json_set($7, '$.sequence', COALESCE(MAX(rowid), 0) + 1) FROM queue`,
      [action.id, action.gameId, action.type, action.createdAt, action.state, action.nextAttemptAt, JSON.stringify({ ...action, revision: crypto.randomUUID() })],
    )
    this.changes.notify()
  }

  async replace(expected: QueueRecord, next: QueueRecord | null) {
    const start = next ? 4 : 1
    const guard = `id = $${start} AND json_extract(payload, '$.revision') IS $${start + 1} AND json_extract(payload, '$.playerId') IS $${start + 2}`
    const params = [expected.id, expected.revision ?? null, expected.playerId ?? null]
    const database = await db()
    const { rowsAffected } = next ? await database.execute(
      `UPDATE queue SET state = $1, next_attempt_at = $2, payload = $3 WHERE ${guard}`,
      [next.state, 'nextAttemptAt' in next ? next.nextAttemptAt : 0, JSON.stringify({ ...next, revision: crypto.randomUUID() }), ...params],
    ) : await database.execute(`DELETE FROM queue WHERE ${guard}`, params)
    if (rowsAffected) this.changes.notify()
    return rowsAffected === 1
  }
}

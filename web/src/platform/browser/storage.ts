import { ApiError } from '@pointfinder/api'
import { QueueStore, type QueueRecord, type PendingAction, type MediaStore } from '@pointfinder/game-core'
import { QueueChanges } from '../queueChanges'
import { OfflineUpgradeBlocked, type AtomicSettings, type CachedSnapshot, type CacheWriteMode, type GameCache } from '../contracts'

const DB_NAME = 'pointfinder'
type Store = 'queue' | 'snapshots' | 'settings' | 'media'
let connection: Promise<IDBDatabase> | undefined
function database(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 4)
    let blocked = false
    request.onupgradeneeded = () => {
      for (const name of ['queue', 'snapshots', 'settings', 'media']) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name)
      }
      const queue = request.transaction!.objectStore('queue')
      if (!queue.indexNames.contains('gameId')) queue.createIndex('gameId', 'gameId')
      if (!queue.indexNames.contains('state')) queue.createIndex('state', 'state')
    }
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return }
      request.result.onversionchange = () => { request.result.close(); connection = undefined }
      resolve(request.result)
    }
    request.onerror = () => { connection = undefined; reject(request.error) }
    request.onblocked = () => { blocked = true; connection = undefined; reject(new OfflineUpgradeBlocked('Offline storage upgrade blocked')) }
  })
  return connection
}
/** Resolve writes only when the transaction commits, so "queued" really means durable. */
async function transaction<T>(store: Store, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode)
    const request = operation(tx.objectStore(store))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error ?? request.error ?? new Error('Offline storage write failed'))
    tx.onerror = () => reject(tx.error ?? request.error)
  })
}
export class BrowserQueueStore extends QueueStore {
  private readonly changes = new QueueChanges()
  onExternalChange = this.changes.subscribe
  records(gameId?: string): Promise<QueueRecord[]> { return transaction('queue', 'readonly', store => gameId ? store.index('gameId').getAll(gameId) : store.getAll()) }
  override async list() {
    const db = await database()
    const index = db.transaction('queue').objectStore('queue').index('state')
    const groups = await Promise.all(['pending', 'in_flight', 'failed'].map(state => new Promise<PendingAction[]>((resolve, reject) => {
      const read = index.getAll(state)
      read.onsuccess = () => resolve(read.result)
      read.onerror = () => reject(read.error)
    })))
    return groups.flat()
  }

  async insert(action: PendingAction) {
    const db = await database()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['queue', 'settings'], 'readwrite')
      const settings = tx.objectStore('settings')
      const read = settings.get('queue.sequence')
      read.onsuccess = () => {
        const sequence = (read.result ?? 0) + 1
        settings.put(sequence, 'queue.sequence')
        tx.objectStore('queue').add({ ...action, sequence, revision: crypto.randomUUID() }, action.id)
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new Error('Queue insert aborted'))
    })
    this.changes.notify()
  }

  async replace(expected: QueueRecord, next: QueueRecord | null) {
    const db = await database()
    const changed = await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('queue', 'readwrite')
      const store = tx.objectStore('queue')
      const read: IDBRequest<QueueRecord | undefined> = store.get(expected.id)
      let matched = false
      read.onsuccess = () => {
        const current = read.result
        if (!current || current.revision !== expected.revision || current.playerId !== expected.playerId) return
        matched = true
        if (next) store.put({ ...next, revision: crypto.randomUUID() }, expected.id)
        else store.delete(expected.id)
      }
      tx.oncomplete = () => resolve(matched)
      tx.onabort = () => reject(tx.error ?? new Error('Queue update aborted'))
    })
    if (changed) this.changes.notify()
    return changed
  }
}
export const browserGameCache: GameCache = {
  async load<T>(key: string) { return (await transaction<CachedSnapshot<T> | undefined>('snapshots', 'readonly', (s) => s.get(key))) ?? null },
  async save<T>(key: string, stateVersion: number, snapshot: T, mode?: CacheWriteMode) {
    const db = await database()
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('snapshots', 'readwrite')
      const store = tx.objectStore('snapshots')
      const read: IDBRequest<CachedSnapshot<T> | undefined> = store.get(key)
      let winner = snapshot
      read.onsuccess = () => {
        if (read.result && (mode === 'create' || read.result.stateVersion > stateVersion)) winner = read.result.snapshot
        else if (!read.result && mode === 'update') tx.abort()
        else store.put({ stateVersion, fetchedAt: new Date().toISOString(), snapshot }, key)
      }
      tx.oncomplete = () => resolve(winner)
      tx.onabort = () => reject(tx.error ?? new Error('Snapshot update aborted'))
    })
  },
  async clear(key, expectedId) {
    await transaction('snapshots', 'readwrite', store => {
      if (expectedId === undefined) return key ? store.delete(key) : store.clear()
      const read = store.get(key!)
      read.onsuccess = () => { if (read.result?.snapshot?.id === expectedId) store.delete(key!) }
      return read
    })
  },
}
export const browserSettings: AtomicSettings = {
  async keys(prefix: string) {
    const range = IDBKeyRange.bound(prefix, prefix + '\uffff')
    return (await transaction('settings', 'readonly', store => store.getAllKeys(range))).map(String)
  },
  async get(key) { return (await transaction<string | undefined>('settings', 'readonly', (s) => s.get(key))) ?? null },
  async set(key, value) { await transaction('settings', 'readwrite', (s) => s.put(value, key)) },
  async remove(key) { await transaction('settings', 'readwrite', (s) => s.delete(key)) },
  async removeRange(start, endExclusive) { await transaction('settings', 'readwrite', store => store.delete(IDBKeyRange.bound(start, endExclusive, false, true))) },
  async compareExchange(key, expected, next) {
    const db = await database()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('settings', 'readwrite')
      const store = tx.objectStore('settings')
      const read = store.get(key)
      let matched = false
      read.onsuccess = () => {
        matched = read.result === expected
        if (!matched) return
        if (next === null) store.delete(key)
        else store.put(next, key)
      }
      tx.oncomplete = () => resolve(matched)
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Settings update failed'))
    })
  },
}

export const browserMediaStore: MediaStore = {
  async put(id, file) { await transaction('media', 'readwrite', (s) => s.put({ file, createdAt: Date.now(), id }, id)) },
  async read(id, offset, length) {
    const record = await transaction<{ file: Blob } | undefined>('media', 'readonly', (s) => s.get(id))
    if (!record) throw new ApiError({ status: 422, code: 'MEDIA_NEEDS_RESELECT', message: 'The saved media is missing' })
    return new Uint8Array(await record.file.slice(offset, offset + length).arrayBuffer())
  },
  async remove(id) { await transaction('media', 'readwrite', (s) => s.delete(id)) },
  async prune(retainedIds) {
    const records = await transaction<{ id: string; createdAt: number }[]>('media', 'readonly', (s) => s.getAll())
    const retained = new Set(retainedIds)
    for (const record of records) {
      if (!retained.has(record.id) && record.createdAt < Date.now() - 86400_000) await transaction('media', 'readwrite', (s) => s.delete(record.id))
    }
  },
}

import type { QueueStore, MediaStore } from '@pointfinder/game-core'
import type { TokenStore, SocketFactory } from '@pointfinder/api'

export class OfflineUpgradeBlocked extends Error {}

export interface CachedSnapshot<T> { stateVersion: number; fetchedAt: string; snapshot: T }
export type CacheWriteMode = 'create' | 'update'
export interface GameCache {
  load<T>(key: string): Promise<CachedSnapshot<T> | null>
  save<T>(key: string, version: number, snapshot: T, mode?: CacheWriteMode): Promise<T>
  clear(key?: string, expectedId?: string): Promise<void>
}
export interface KeyValueStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  remove(key: string): Promise<void>
}
export interface AtomicSettings extends KeyValueStore {
  keys(prefix: string): Promise<string[]>
  compareExchange(key: string, expected: string, next: string | null): Promise<boolean>
  removeRange(start: string, endExclusive: string): Promise<void>
}
export interface PlatformServices {
  fetch: typeof fetch
  tokens: TokenStore
  queue: QueueStore
  cache: GameCache
  /** Secret storage for the account session; defaults to the platform's secrets store. */
  secrets?: KeyValueStore
  settings: KeyValueStore
  socketFactory: SocketFactory
  media: MediaStore
}

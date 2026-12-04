import { isNative } from './runtime'
import { BrowserQueueStore, browserGameCache, browserSettings, browserMediaStore } from './browser/storage'
import { BrowserTokenStore } from './browser/tokenStore'
import { platformFetch } from './http'
import type { AtomicSettings, PlatformServices, GameCache, KeyValueStore } from './contracts'

export { isNative } from './runtime'
export type { PlatformServices } from './contracts'
export const kv: AtomicSettings & { remove(key: string, expected?: string): Promise<void> } = {
  keys: async prefix => isNative() ? (await import('./tauri/kv')).kv.keys(prefix) : browserSettings.keys(prefix),
  get: async (key) => isNative() ? (await import('./tauri/kv')).kv.get(key) : browserSettings.get(key),
  set: async (key, value) => isNative() ? (await import('./tauri/kv')).kv.set(key, value) : browserSettings.set(key, value),
  remove: async (key: string, expected?: string) => {
    const store = isNative() ? (await import('./tauri/kv')).kv : browserSettings
    if (expected === undefined) await store.remove(key)
    else await store.compareExchange(key, expected, null)
  },
  removeRange: async (start, end) => (isNative() ? (await import('./tauri/kv')).kv : browserSettings).removeRange(start, end),
  compareExchange: async (key, expected, next) => (isNative() ? (await import('./tauri/kv')).kv : browserSettings).compareExchange(key, expected, next),
}
/** Secrets that must survive reinstalls of the web bundle: Keychain / Keystore on phones, localStorage in the browser. */
export const secrets: KeyValueStore = {
  get: async (key) => isNative() ? (await import('./tauri/secureKv')).secureKv.get(key) : localStorage.getItem(`pf.${key}`),
  set: async (key, value) => isNative() ? (await import('./tauri/secureKv')).secureKv.set(key, value) : localStorage.setItem(`pf.${key}`, value),
  remove: async (key) => isNative() ? (await import('./tauri/secureKv')).secureKv.remove(key) : localStorage.removeItem(`pf.${key}`),
}
export const gameCache: GameCache = {
  load: async (key) => isNative() ? (await import('./tauri/gameCache')).gameCache.load(key) : browserGameCache.load(key),
  save: async (key, version, snapshot, mode) => isNative() ? (await import('./tauri/gameCache')).gameCache.save(key, version, snapshot, mode) : browserGameCache.save(key, version, snapshot, mode),
  clear: async (key, expectedId) => isNative() ? (await import('./tauri/gameCache')).gameCache.clear(key, expectedId) : browserGameCache.clear(key, expectedId),
}
export async function createPlatformServices(): Promise<PlatformServices> {
  if (isNative()) {
    const [{ SecureTokenStore }, { SqliteQueueStore }, { tauriSocketFactory }] = await Promise.all([
      import('./tauri/secureTokenStore'), import('./tauri/sqliteQueueStore'), import('./tauri/socketFactory'),
    ])
    const { nativeMediaStore } = await import('./tauri/media')
    return { fetch: platformFetch, tokens: new SecureTokenStore(), queue: new SqliteQueueStore(), cache: gameCache, settings: kv, socketFactory: tauriSocketFactory, media: nativeMediaStore }
  }
  const { browserSocketFactory } = await import('./browser/socketFactory')
  return { fetch: platformFetch, tokens: new BrowserTokenStore(), queue: new BrowserQueueStore(), cache: gameCache, settings: kv, socketFactory: browserSocketFactory, media: browserMediaStore }
}

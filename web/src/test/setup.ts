// Initialise the app's i18n instance explicitly. Screens used to get it by accident through '@/lib/utils'.
import '@/i18n'
import '@testing-library/jest-dom/vitest'
import { webcrypto } from 'node:crypto'
import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { server } from './msw/server'

// The first render of a file also loads its modules. On a busy machine or CI runner that takes
// longer than the default second, so wait longer before calling something missing.
configure({ asyncUtilTimeout: 5000 })

vi.mock('@/platform/browser/storage', async importOriginal => {
  const actual = await importOriginal<typeof import('@/platform/browser/storage')>()
  const settings: typeof actual.browserSettings = {
    async get(key) { return sessionStorage.getItem(key) },
    async set(key, value) { sessionStorage.setItem(key, value) },
    async remove(key) { sessionStorage.removeItem(key) },
    async removeRange(start, endExclusive) { for (const key of Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index)!)) if (key >= start && key < endExclusive) sessionStorage.removeItem(key) },
    async compareExchange(key, expected, next) {
      if (sessionStorage.getItem(key) !== expected) return false
      if (next === null) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, next)
      return true
    },
    async keys(prefix) { return Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index)!).filter(key => key.startsWith(prefix)) },
  }
  return { ...actual, get browserSettings() { return typeof indexedDB === 'undefined' ? settings : actual.browserSettings } }
})
if (!crypto.subtle) Object.defineProperty(crypto, 'subtle', { configurable: true, value: webcrypto.subtle })

// jsdom (and some newer Node versions) do not provide a working Storage
// implementation, so window.localStorage / window.sessionStorage can be
// undefined or throw "localStorage.setItem is not a function". Install a
// simple in-memory Storage so tests are Node-version-agnostic.
class MemoryStorage implements Storage {
  private store = new Map<string, string>()

  get length(): number {
    return this.store.size
  }

  clear(): void {
    this.store.clear()
  }

  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) as string) : null
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null
  }

  removeItem(key: string): void {
    this.store.delete(key)
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value))
  }
}

Object.defineProperty(window, 'localStorage', {
  configurable: true,
  writable: true,
  value: new MemoryStorage(),
})

Object.defineProperty(window, 'sessionStorage', {
  configurable: true,
  writable: true,
  value: new MemoryStorage(),
})

// jsdom does not implement window.matchMedia — stub it for components that use useMediaQuery
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})

beforeAll(() => server.listen({ onUnhandledRequest: 'warn' }))
afterEach(() => {
  cleanup()
  server.resetHandlers()
  window.localStorage.clear()
  window.sessionStorage.clear()
})
afterAll(() => server.close())

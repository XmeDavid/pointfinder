import { afterEach, describe, expect, it, vi } from 'vitest'
import { isStaleChunkError, recoverFromStaleBundle, reloadAppShell } from './staleBundle'

function fakeWindow() {
  const listeners = new Map<string, EventListener[]>()
  const store = new Map<string, string>()
  const reload = vi.fn()
  const fetch = vi.fn(async () => new Response('', { headers: { 'content-type': 'text/html' } }))
  const win = {
    addEventListener: (type: string, fn: EventListener) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: EventListener) => listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn)),
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    location: { reload },
    navigator: { onLine: true },
    fetch,
  } as unknown as Window
  const fire = (type: string, event: Event) => (listeners.get(type) ?? []).forEach((fn) => fn(event))
  return { win, fire, reload, store, fetch }
}

describe('recoverFromStaleBundle', () => {
  afterEach(() => vi.restoreAllMocks())

  it('immediately reloads once on a required chunk preload, then stops so a broken build cannot loop', () => {
    const { win, fire, fetch, reload, store } = fakeWindow()
    recoverFromStaleBundle(win)
    const event = new Event('vite:preloadError', { cancelable: true })
    fire('vite:preloadError', event)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(true)
    fire('vite:preloadError', new Event('vite:preloadError', { cancelable: true }))
    expect(reload).toHaveBeenCalledTimes(1)
    expect(store.size).toBe(1)
  })

  it('does not discard the page or spend the reload on a disconnected shell', async () => {
    const { win, fire, store, fetch, reload } = fakeWindow()
    recoverFromStaleBundle(win, () => true)
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const event = new Event('vite:preloadError', { cancelable: true })
    fire('vite:preloadError', event)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    expect(reload).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
    expect(store.size).toBe(0)
    fire('vite:preloadError', event)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
  })

  it('permits an explicit retry after the automatic reload was spent', async () => {
    const { win, fire, reload } = fakeWindow()
    recoverFromStaleBundle(win, () => true)
    fire('vite:preloadError', new Event('vite:preloadError'))
    fire('vite:preloadError', new Event('vite:preloadError'))
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
    await reloadAppShell(win)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('does not automatically reload if the loop guard cannot be persisted', () => {
    const { win, fire, reload } = fakeWindow()
    recoverFromStaleBundle(win)
    vi.spyOn(win.sessionStorage, 'setItem').mockImplementation(() => { throw new Error('Storage blocked') })
    fire('vite:preloadError', new Event('vite:preloadError'))
    expect(reload).not.toHaveBeenCalled()
  })

  it('reloads on a rejected dynamic import but leaves other rejections alone', async () => {
    const { win, fire, reload } = fakeWindow()
    recoverFromStaleBundle(win)
    const other = { reason: new Error('Network error'), preventDefault: vi.fn() } as unknown as Event
    fire('unhandledrejection', other)
    expect(reload).not.toHaveBeenCalled()
    const stale = { reason: new TypeError('error loading dynamically imported module: https://x/assets/Welcome-1.js'), preventDefault: vi.fn() } as unknown as Event
    fire('unhandledrejection', stale)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  it('recognises the chunk failure messages of the major browsers', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: x'))).toBe(true)
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleChunkError(new Error('boom'))).toBe(false)
  })
})

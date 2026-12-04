/**
 * After a deploy, a tab that still runs the previous build asks for lazy
 * chunks that no longer exist on the server. Vite reports that as
 * `vite:preloadError`; the browser as a rejected dynamic import. Either way
 * the only fix is a fresh page, so reload once per tab session. The flag is
 * kept until the tab closes: clearing it after render would let a chunk that
 * is truly broken reload the page forever instead of reaching the error screen.
 */
const FLAG = 'pf.stale-bundle-reload'

export function isStaleChunkError(reason: unknown): boolean {
  const message = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : ''
  return /dynamically imported module|Importing a module script failed|Failed to fetch dynamically imported module/i.test(message)
}

export async function reloadAppShell(win: Window, once = false): Promise<void> {
  try {
    if (once && (!win.navigator.onLine || win.sessionStorage.getItem(FLAG) === '1')) return
    const shell = await win.fetch('/index.html', { cache: 'no-store' })
    if (!shell.ok || shell.redirected || !shell.headers.get('content-type')?.startsWith('text/html')) return
    if (once) {
      if (win.sessionStorage.getItem(FLAG) === '1') return
      win.sessionStorage.setItem(FLAG, '1')
    }
    win.location.reload()
  } catch {
    return
  }
}

export function recoverFromStaleBundle(win: Window = window): () => void {
  const onPreloadError = () => { void reloadAppShell(win, true) }
  const onRejection = (event: PromiseRejectionEvent) => {
    if (isStaleChunkError(event.reason)) void reloadAppShell(win, true)
  }
  win.addEventListener('vite:preloadError', onPreloadError)
  win.addEventListener('unhandledrejection', onRejection)
  return () => {
    win.removeEventListener('vite:preloadError', onPreloadError)
    win.removeEventListener('unhandledrejection', onRejection)
  }
}

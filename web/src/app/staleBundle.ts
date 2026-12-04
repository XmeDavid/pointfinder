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

async function shellAvailable(win: Window): Promise<boolean> {
  try {
    const shell = await win.fetch('/index.html', { cache: 'no-store' })
    return shell.ok && !shell.redirected && shell.headers.get('content-type')?.startsWith('text/html') === true
  } catch {
    return false
  }
}

export async function reloadAppShell(win: Window): Promise<void> {
  if (await shellAvailable(win)) win.location.reload()
}

export function recoverFromStaleBundle(win: Window = window, isLoadingCatalog = () => false): () => void {
  const recover = async (event: Event) => {
    try {
      if (!win.navigator.onLine || win.sessionStorage.getItem(FLAG) === '1') return
      const optional = isLoadingCatalog()
      if (optional && (!await shellAvailable(win) || win.sessionStorage.getItem(FLAG) === '1')) return
      win.sessionStorage.setItem(FLAG, '1')
      if (!optional) event.preventDefault()
      win.location.reload()
    } catch {
      return
    }
  }
  const onPreloadError = (event: Event) => { void recover(event) }
  const onRejection = (event: PromiseRejectionEvent) => {
    if (isStaleChunkError(event.reason)) void recover(event)
  }
  win.addEventListener('vite:preloadError', onPreloadError)
  win.addEventListener('unhandledrejection', onRejection)
  return () => {
    win.removeEventListener('vite:preloadError', onPreloadError)
    win.removeEventListener('unhandledrejection', onRejection)
  }
}

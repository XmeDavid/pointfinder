import { isNative } from './runtime'

/** Keep checkout/portal navigation out of the bundled mobile webview. */
export async function openExternal(url: string): Promise<void> {
  const target = new URL(url)
  if (target.protocol !== 'https:' && target.protocol !== 'http:') throw new Error('Unsupported external URL')
  if (isNative()) await (await import('@tauri-apps/plugin-opener')).openUrl(target.href)
  else window.location.href = target.href
}

/** Take this tab somewhere else. `replace` leaves no entry for the Back button to return to. */
export function leaveFor(url: string, replace = false): void {
  if (replace) window.location.replace(url)
  else window.location.assign(url)
}

/**
 * Open an empty browser tab during a user gesture, to be pointed at a URL that is
 * still being fetched. `noopener` would make `window.open` return null even when the
 * tab opens, so the opener link is cut by hand instead. Returns null when blocked.
 */
export function openPendingTab(): Window | null {
  const tab = window.open('', '_blank')
  if (tab) tab.opener = null
  return tab
}

import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link'
import { buildBaseEntryLink, parseJoinLink, parseTagUrl, type TagPayload } from '@pointfinder/game-core'
import { isNative } from '@/platform'
import { createNativeIntake } from '../intake'

export type IncomingLink =
  | { kind: 'join'; code: string | null; url: string }
  | { kind: 'base'; baseId: string; url: string }
  | { kind: 'tag'; tag: TagPayload; url: string }
  | { kind: 'dashboard'; url: string }
  | { kind: 'unknown'; url: string }

export function classifyLink(url: string, source: 'event' | 'current' = 'event'): IncomingLink {
  const join = parseJoinLink(url)
  if (join?.baseId) return { kind: 'base', baseId: join.baseId, url: buildBaseEntryLink(join.baseId) }
  if (join) return { kind: 'join', ...join, url }
  const tag = parseTagUrl(url)
  if (tag && (!tag.token || source === 'current')) return { kind: 'base', baseId: tag.baseId, url: buildBaseEntryLink(tag.baseId) }
  if (tag) return { kind: 'tag', tag, url }
  try {
    const parsed = new URL(url)
    if (['https:', 'http:'].includes(parsed.protocol) && ['pointfinder.pt', 'pointfinder.ch'].includes(parsed.hostname) && /^\/dashboard(?:\/|$)/.test(parsed.pathname)) return { kind: 'dashboard', url }
  } catch {
    /* not a URL */
  }
  return { kind: 'unknown', url }
}

/**
 * Universal links (iOS) and app links (Android): a tag tapped from the home screen opens
 * the app with its URL. Delivers the link that launched the app plus any that arrive while
 * running. Returns an unsubscribe.
 */
const linkIntake = createNativeIntake<IncomingLink>(async (emit) => {
  const seen = new Map<string, number>()
  const deliver = (urls: string[] | null, source: 'event' | 'current') => {
    for (const url of urls ?? []) {
      const now = Date.now()
      for (const [key, at] of seen) if (now - at > 2000) seen.delete(key)
      if (seen.has(url)) continue
      if (source === 'event') seen.set(url, now)
      emit(classifyLink(url, source))
    }
  }
  await onOpenUrl(urls => deliver(urls, 'event'))
  const current = await getCurrent().catch(() => null)
  if (!seen.size) deliver(current, 'current')
})
export async function listenForLinks(handler: (link: IncomingLink) => void, options: { signal?: AbortSignal } = {}): Promise<() => void> {
  return isNative() ? linkIntake(handler, options) : () => {}
}

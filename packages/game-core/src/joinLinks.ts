import { normalizeBaseId, CANONICAL_TAG_HOST, TAG_HOSTS } from './tags'

function normalizeCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, '').toUpperCase()
  return /^[A-Z0-9]{4,32}$/.test(code) ? code : null
}

export function buildJoinLink(code: string | null = null, host: typeof TAG_HOSTS[number] = CANONICAL_TAG_HOST): string {
  const params = new URLSearchParams({ v: '1' })
  if (code) params.set('code', code)
  return `https://${host}/join?${params}`
}

export function buildBaseEntryLink(baseId: string, host: typeof TAG_HOSTS[number] = CANONICAL_TAG_HOST): string {
  const id = normalizeBaseId(baseId)
  if (!id) throw new Error('Invalid base ID')
  return `${buildJoinLink(null, host)}&base=${id}`
}

export function parseJoinLink(input: string): { code: string | null; baseId?: string } | null {
  let url: URL
  try { url = new URL(input) } catch { return null }
  if (url.protocol !== 'https:' || !TAG_HOSTS.some(host => url.host === host) || url.username || url.password) return null
  const match = /^\/join(?:\/([^/]+))?\/?$/.exec(url.pathname)
  if (!match || ['account', 'recover'].includes(match[1]?.toLowerCase() ?? '')) return null
  if (url.searchParams.has('v') && url.searchParams.get('v') !== '1') return null
  const raw = url.searchParams.get('code') ?? url.searchParams.get('joinCode') ?? url.searchParams.get('join_code') ?? url.searchParams.get('join') ?? match[1]
  if (url.searchParams.has('base')) {
    const baseId = normalizeBaseId(url.searchParams.get('base'))
    return baseId && url.searchParams.get('v') === '1' && raw === undefined ? { code: null, baseId } : null
  }
  if (raw === undefined) return { code: null }
  const code = normalizeCode(raw)
  return code ? { code } : null
}

export function parseJoinCode(input: string | null | undefined): string | null {
  return input ? normalizeCode(input.trim()) ?? parseJoinLink(input.trim())?.code ?? null : null
}

import { useEffect, useRef } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { parseTagUrl, type TagPayload } from '@pointfinder/game-core'
import { useAuth } from './services'
import { useAuthStore } from '@/lib/auth/store'
import { listenForTags } from '@/platform/nfc'
import { listenForLinks } from '@/platform/deepLinks'
import { kv } from '@/platform'
import { ArrivalToast } from '@/features/player/components/ArrivalToast'

const PENDING_TAG = 'pending-tag'
export function TagIntake() {
  const auth = useAuth()
  const operator = useAuthStore((s) => s.isAuthenticated)
  const navigate = useNavigate()
  const location = useLocation()
  const openingTag = useRef<string | null>(null)
  useEffect(() => {
    let disposed = false
    const controller = new AbortController()
    const unsubs: Array<() => void> = []
    const open = async (tag: TagPayload) => {
      if (disposed || operator) return
      if (auth.kind === 'player') {
        const destination = `/base/${encodeURIComponent(tag.baseId)}?token=${encodeURIComponent(tag.token ?? '')}`
        openingTag.current = destination
        navigate(destination, { replace: true })
      } else {
        await kv.set(PENDING_TAG, JSON.stringify(tag))
        if (!disposed) navigate('/join', { replace: true })
      }
    }
    const register = (off: () => void) => disposed ? off() : unsubs.push(off)
    void listenForTags((tag) => { void open(tag).catch(console.error) }, { signal: controller.signal }).then(register).catch(console.error)
    void listenForLinks((link) => {
      if (link.kind === 'tag') void open(link.tag).catch(console.error)
      if (link.kind === 'dashboard' && !disposed) navigate('/dashboard')
    }, { signal: controller.signal }).then(register).catch(console.error)
    if (location.pathname.startsWith('/tag/')) {
      const tag = parseTagUrl(`https://pointfinder.pt${location.pathname}${location.search}`)
      if (tag) void open(tag).catch(console.error)
      else navigate('/join', { replace: true })
    } else if (auth.kind === 'player' && !operator && openingTag.current === location.pathname + location.search) {
      openingTag.current = null
      void kv.remove(PENDING_TAG).catch(console.error)
    } else if (auth.kind === 'player' && !operator) {
      void kv.get(PENDING_TAG).then((pending) => { if (pending && !disposed) return open(JSON.parse(pending) as TagPayload) }).catch(console.error)
    }
    return () => { disposed = true; controller.abort(); unsubs.forEach((off) => off()) }
  }, [auth.kind, operator, navigate, location.key, location.pathname, location.search])
  return <><ArrivalToast /><Outlet /></>
}

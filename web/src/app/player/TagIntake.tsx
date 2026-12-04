import { useCallback, useRef } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { parseTagUrl, type TagPayload } from '@pointfinder/game-core'
import { useAuth, useServices } from './services'
import { captureTag, tagNavigation } from './tagVisit'
import { useAuthStore } from '@/lib/auth/store'
import { listenForTags } from '@/platform/nfc'
import { listenForLinks } from '@/platform/deepLinks'
import { kv } from '@/platform'
import { ArrivalToast } from '@/features/player/components/ArrivalToast'

const PENDING_TAG = 'pending-tag'
type SavedTag = TagPayload & { intentId?: string; capturedAt?: number }
const destination = (tag: TagPayload) => `/base/${encodeURIComponent(tag.baseId)}?token=${encodeURIComponent(tag.token ?? '')}`
export function TagIntake() {
  const auth = useAuth()
  const { queue } = useServices()
  const operator = useAuthStore((s) => s.isAuthenticated)
  const navigate = useNavigate()
  const location = useLocation()
  const restoring = useRef<{ value: string; capture: ReturnType<typeof captureTag>; owner: string; game: string } | null>(null)
  const intake = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return
    let disposed = false
    const controller = new AbortController()
    const unsubs: Array<() => void> = []
    const open = async (tag: SavedTag, savedTagValue?: string) => {
      if (disposed || operator) return
      if (auth.kind === 'player') {
        const path = destination(tag)
        const prior = restoring.current
        const capture = prior && prior.value === savedTagValue && prior.owner === auth.playerId && prior.game === auth.gameId ? prior.capture : captureTag(queue, auth.gameId, tag.baseId, tag.token ?? '', tag)
        if (savedTagValue) restoring.current = { value: savedTagValue, capture, owner: auth.playerId, game: auth.gameId }
        let state
        try { state = await capture } catch (error) { if (restoring.current?.capture === capture) restoring.current = null; throw error }
        if (!disposed) navigate(path, { replace: true, state: { ...state, savedTagValue } })
      } else {
        await kv.set(PENDING_TAG, JSON.stringify({ ...tag, intentId: crypto.randomUUID(), capturedAt: Date.now() }))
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
    } else if (auth.kind === 'player' && !operator) {
      const path = location.pathname + location.search
      const state = location.state
      void (async () => {
        if (tagNavigation(state) && state.gameId === auth.gameId && state.playerId === auth.playerId && state.savedTagValue && destination(JSON.parse(state.savedTagValue)) === path) {
          await kv.remove(PENDING_TAG, state.savedTagValue)
          if (restoring.current?.value === state.savedTagValue) restoring.current = null
        }
        const pending = await kv.get(PENDING_TAG)
        if (pending && !disposed) await open(JSON.parse(pending), pending)
      })().catch(console.error)
    }
    return () => { disposed = true; controller.abort(); unsubs.forEach((off) => off()) }
  }, [auth, queue, operator, navigate, location])
  return <><span hidden ref={intake} /><ArrivalToast /><Outlet /></>
}

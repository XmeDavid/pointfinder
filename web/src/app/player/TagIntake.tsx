import { useCallback, useRef } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { parseTagUrl, type TagPayload } from '@pointfinder/game-core'
import { useAuth, useServices } from './services'
import { captureTag, tagNavigation } from './tagVisit'
import { failurePath, pendingSignIn } from '@/lib/auth/oidc'
import { useAuthStore } from '@/lib/auth/store'
import { listenForTags } from '@/platform/nfc'
import { listenForLinks } from '@/platform/deepLinks'
import { acknowledgeTagJoin, joinIntent, startTagJoin, tagDestination, tagOwner, tagState } from './tagJoin'
import { ArrivalToast } from '@/features/player/components/ArrivalToast'

export function TagIntake() {
  const auth = useAuth()
  const { client, queue } = useServices()
  const operator = useAuthStore((s) => s.isAuthenticated)
  const navigate = useNavigate()
  const location = useLocation()
  const state = tagState(location.state)
  const owner = auth.kind === 'player' ? tagOwner(auth) : null
  const restoring = useRef<{ key: string; owner: string; capture: ReturnType<typeof captureTag> } | null>(null)
  const intake = useCallback((node: HTMLSpanElement | null) => {
    if (!node) return
    let disposed = false
    let scans = 0
    const controller = new AbortController()
    const unsubs: Array<() => void> = []
    const open = async (tag: TagPayload, saved?: { intentId: string; capturedAt: number }, entryKey?: string) => {
      if (disposed || operator) return
      const generation = ++scans
      if (auth.kind === 'player') {
        const liveOwner = () => client.session.current.kind === 'player' && tagOwner(client.session.current) === owner
        if (!owner || !liveOwner()) return
        const key = saved?.intentId ?? entryKey
        const prior = restoring.current
        const capture = key && prior?.key === key && prior.owner === owner ? prior.capture : captureTag(queue, auth.gameId, tag.baseId, tag.token ?? '', saved)
        if (key) restoring.current = { key, owner, capture }
        let visit
        try { visit = await capture } catch (error) { if (restoring.current?.capture === capture) restoring.current = null; throw error }
        if (!disposed && generation === scans && liveOwner()) return navigate(tagDestination(tag), { replace: true, state: saved ? { ...visit, ...state, tagOwner: owner } : visit })
      } else {
        const pending = await startTagJoin(tag)
        if (!disposed && generation === scans) return navigate('/join', { replace: true, state: pending })
      }
    }
    const register = (off: () => void) => disposed ? off() : unsubs.push(off)
    void listenForTags((tag) => { void open(tag).catch(console.error) }, { signal: controller.signal }).then(register).catch(console.error)
    void listenForLinks((link) => {
      if (link.kind === 'tag') void open(link.tag).catch(console.error)
      if (link.kind === 'dashboard' && !disposed) navigate('/dashboard')
      if (link.kind === 'signIn' && !disposed) {
        if (link.handoff) navigate(`/auth/oidc-complete#handoff=${encodeURIComponent(link.handoff)}`, { replace: true })
        else void pendingSignIn().then((pending) => { if (!disposed) navigate(failurePath(link.error ?? '1', pending), { replace: true }) }).catch(console.error)
      }
    }, { signal: controller.signal }).then(register).catch(console.error)
    if (location.pathname.startsWith('/tag/')) {
      const tag = parseTagUrl(`https://pointfinder.pt${location.pathname}${location.search}`)
      if (tag) void open(tag, undefined, location.key).catch(console.error)
      else navigate('/join', { replace: true })
    } else if (auth.kind === 'player' && !operator && state) {
      if (location.pathname === '/join') {
        void joinIntent(state).then(intent => {
          if (disposed || scans) return
          if (intent?.owner === owner) return open(intent.tag, intent)
          if (!intent || intent.owner !== null) return navigate('/join', { replace: true })
        }).catch(console.error)
      } else if (tagNavigation(location.state) && location.state.playerId === auth.playerId && location.state.gameId === auth.gameId) {
        void acknowledgeTagJoin(state, auth, location.pathname + location.search, location.state.tagVisit).catch(console.error)
      }
    }
    return () => { disposed = true; controller.abort(); unsubs.forEach((off) => off()) }
  }, [auth, client, queue, operator, navigate, location, state, owner])
  if (state?.tagOwner && (state.tagOwner !== owner || operator)) return <Navigate to={owner ? '/map' : '/join'} replace />
  return <><span hidden ref={intake} /><ArrivalToast /><Outlet /></>
}

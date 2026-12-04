import { useEffect } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { parseTagUrl, type TagPayload } from '@pointfinder/game-core'
import { useAuth } from './services'
import { useAuthStore } from '@/lib/auth/store'
import { listenForTags } from '@/platform/nfc'
import { listenForLinks } from '@/platform/deepLinks'
import { acknowledgeTagJoin, startTagJoin, tagDestination, tagOwner, tagState } from './tagJoin'
import { ArrivalToast } from '@/features/player/components/ArrivalToast'

export function TagIntake() {
  const auth = useAuth()
  const operator = useAuthStore((s) => s.isAuthenticated)
  const navigate = useNavigate()
  const location = useLocation()
  const state = tagState(location.state)
  const owner = auth.kind === 'player' ? tagOwner(auth) : null
  useEffect(() => {
    let disposed = false
    const controller = new AbortController()
    const unsubs: Array<() => void> = []
    const open = async (tag: TagPayload) => {
      if (disposed || operator) return
      if (auth.kind === 'player') {
        return navigate(tagDestination(tag), { replace: true })
      } else {
        return navigate('/join', { replace: true, state: startTagJoin(tag) })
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
      acknowledgeTagJoin(state, auth, location.pathname + location.search)
    }
    return () => { disposed = true; controller.abort(); unsubs.forEach((off) => off()) }
  }, [auth, operator, navigate, location.key, location.pathname, location.search, state])
  if (state?.tagOwner && (state.tagOwner !== owner || operator)) return <Navigate to={owner ? '/map' : '/join'} replace />
  return <><ArrivalToast /><Outlet /></>
}

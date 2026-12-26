import { useCallback } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import type { TagPayload } from '@pointfinder/game-core'
import { useAuth, useServices } from './services'
import { captureTag } from './tagVisit'
import { useAuthStore } from '@/lib/auth/store'
import { listenForTags } from '@/platform/nfc'
import { listenForLinks } from '@/platform/deepLinks'
import { isNativeEntry } from '@/platform/runtime'
import { startTagJoin, tagOwner, tagState } from './tagJoin'
import { ArrivalToast } from '@/features/player/components/ArrivalToast'

export function TagIntake() {
  const auth = useAuth()
  const { client, queue } = useServices()
  const operator = useAuthStore(s => s.isAuthenticated)
  const navigate = useNavigate()
  const state = tagState(useLocation().state)
  const owner = auth.kind === 'player' ? tagOwner(auth) : null
  const intake = useCallback((node: HTMLSpanElement | null) => {
    if (!node || !isNativeEntry()) return
    const controller = new AbortController()
    const { signal } = controller
    let latest = 0
    const open = async (tag: TagPayload) => {
      if (signal.aborted || useAuthStore.getState().isAuthenticated) return
      const session = client.session.current
      const generation = ++latest
      if (session.kind !== 'player') {
        navigate('/join', { replace: true, state: startTagJoin(tag) })
        return
      }
      const visit = await captureTag(queue, session.gameId, tag.baseId, tag.token ?? '')
      if (!signal.aborted && generation === latest && client.session.current === session && !useAuthStore.getState().isAuthenticated) {
        navigate(`/base/${encodeURIComponent(tag.baseId)}`, { replace: true, state: visit })
      }
    }
    const scan = (tag: TagPayload) => { void open(tag).catch(console.error) }
    void listenForTags(scan, { signal }).catch(console.error)
    void listenForLinks(link => {
      if (signal.aborted) return
      if (link.kind === 'tag') return scan(link.tag)
      if (link.kind === 'unknown') return
      ++latest
      if (link.kind === 'base' && !useAuthStore.getState().isAuthenticated) navigate(client.session.current.kind === 'player' ? `/base/${link.baseId}` : '/join')
      if (link.kind === 'dashboard') navigate('/dashboard')
      if (link.kind === 'join') navigate(link.code ? `/join?code=${encodeURIComponent(link.code)}` : '/join')
    }, { signal }).catch(console.error)
    return () => controller.abort()
  }, [client, queue, navigate])
  if (state?.tagOwner && (state.tagOwner !== owner || operator)) return <Navigate to={owner ? '/map' : '/join'} replace />
  return <><span hidden ref={intake} /><ArrivalToast /><Outlet /></>
}

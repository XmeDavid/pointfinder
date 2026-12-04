import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { draftKey, useDraftStore } from '@/features/build/drafts/draftStore'
import { useAuthStore } from '@/lib/auth/store'
import { canLaunch, readinessKey } from './readiness'

it('checks unsaved setup drafts synchronously for this operator and game only', () => {
  const client = new QueryClient()
  const store = useDraftStore.getState()
  const user = useAuthStore.getState().user?.id
  const setup = draftKey(user, 'current', 'challenge', 'riddle')
  const unrelated = [draftKey('other-user', 'current', 'base', 'oak'), draftKey(user, 'other-game', 'base', 'oak'),
    draftKey(user, 'current', 'document', 'notes')]
  client.setQueryData(readinessKey('current'), { issues: [], totalRules: 21 })
  try {
    for (const key of unrelated) store.write(key, { name: 'new' }, { name: 'old' })
    expect(canLaunch(client, 'current')).toBe(true)
    store.write(setup, { name: 'new' }, { name: 'old' })
    expect(canLaunch(client, 'current')).toBe(false)
    store.clear(setup)
    expect(canLaunch(client, 'current')).toBe(true)
  } finally {
    for (const key of [...unrelated, setup]) store.clear(key)
    client.clear()
  }
})

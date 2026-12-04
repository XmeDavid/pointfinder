import 'fake-indexeddb/auto'
import { QueryClient } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { kv } from '@/platform'
import { draftKey, flushDraftWrites, quizDraftIndex, useDraftStore } from '@/features/build/drafts/draftStore'
import { useAuthStore } from '@/lib/auth/store'
import { canLaunch, readinessKey } from './readiness'

it('checks unsaved setup drafts synchronously for this operator and game only', async () => {
  const client = new QueryClient()
  const store = useDraftStore.getState()
  const user = useAuthStore.getState().user?.id
  const setup = draftKey(user, 'current', 'challenge', 'riddle')
  const unrelated = [draftKey('other-user', 'current', 'base', 'oak'), draftKey(user, 'other-game', 'base', 'oak'),
    draftKey(user, 'current', 'document', 'notes')]
  client.setQueryData(readinessKey('current'), { issues: [], totalRules: 21 })
  expect(canLaunch(client, 'current')).toBe(false)
  await client.fetchQuery(quizDraftIndex(user, 'current', ''))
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

it('restores only this account and game’s persisted quiz blockers before launch', async () => {
  const client = new QueryClient()
  const account = useAuthStore.getState().user?.id
  const game = 'durable-setup'
  const store = useDraftStore.getState()
  const current = draftKey(account, game, 'quiz', 'base:host')
  const unrelated = [draftKey('another-operator', game, 'quiz', 'other:host'), draftKey(account, 'another-game', 'quiz', 'other:host')]
  try {
    for (const key of [current, ...unrelated]) store.write(key, { minPassMarks: 3 }, { minPassMarks: 2 })
    await flushDraftWrites(); store.resetAll()
    client.setQueryData(readinessKey(game), { issues: [], totalRules: 21 })
    expect(canLaunch(client, game)).toBe(false)
    expect(await client.fetchQuery(quizDraftIndex(account, game, ''))).toEqual(['base'])
    expect(canLaunch(client, game)).toBe(false)
    store.clear(current)
    expect(await client.fetchQuery(quizDraftIndex(account, game, ''))).toEqual([])
    expect(canLaunch(client, game)).toBe(true)
  } finally {
    for (const key of [current, ...unrelated]) store.clear(key)
    await flushDraftWrites(); client.clear()
  }
})

it('does not treat an unreadable draft index as permission to launch', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const game = 'unreadable-setup'
  const index = quizDraftIndex(useAuthStore.getState().user?.id, game, '')
  client.setQueryData(readinessKey(game), { issues: [], totalRules: 21 })
  await client.fetchQuery(index)
  const read = vi.spyOn(kv, 'keys').mockRejectedValueOnce(new Error('Storage unavailable'))
  try {
    await expect(client.fetchQuery(index)).rejects.toThrow('Storage unavailable')
    expect(canLaunch(client, game)).toBe(false)
  } finally { read.mockRestore(); client.clear() }
})

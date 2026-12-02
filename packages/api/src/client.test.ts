import { expect, it, vi } from 'vitest'
import { createClient } from './client'
import { MemoryTokenStore, type StoredAuth } from './auth'

it('clears the current participation after an empty 401 without refreshing or replaying the request', async () => {
  const store = new MemoryTokenStore()
  const fetch = vi.fn(async () => new Response(null, { status: 401 }))
  const onLogout = vi.fn()
  const client = createClient({ baseUrl: 'https://test.invalid', tokenStore: store, fetch, onLogout, socketFactory: async () => { throw new Error('unused') } })
  await client.session.setPlayer({ token: 'guest', player: { id: 'p', displayName: 'Ana', deviceId: 'phone' }, team: { id: 't', name: 'Team', color: '' }, game: { id: 'g', name: 'Game', description: '', status: 'live' } })

  await expect(client.api.player.notifications()).rejects.toMatchObject({ status: 401 })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(onLogout).toHaveBeenCalledWith('server_revoked')
  expect(client.session.current.kind).toBe('none')
  expect(await store.load()).toBeNull()
})

it('an old player request cannot log out a newer player when its 401 arrives late', async () => {
  let respond!: (response: Response) => void
  let started!: () => void
  const ready = new Promise<void>((resolve) => { started = resolve })
  const store = new MemoryTokenStore()
  const old: StoredAuth = { kind: 'player', token: 'old', playerId: 'old', teamId: 't', gameId: 'g', displayName: '', teamName: '', teamColor: '', gameName: '', gameStatus: 'live' }
  await store.save(old)
  const client = createClient({ baseUrl: 'https://test.invalid', tokenStore: store, socketFactory: async () => { throw new Error('unused') }, fetch: async () => {
    started()
    return new Promise<Response>((resolve) => { respond = resolve })
  } })
  const pending = client.api.player.notifications().catch((error) => error)
  await ready
  await client.session.setPlayer({ token: 'new', player: { id: 'new', displayName: '', deviceId: 'device' }, team: { id: 't', name: '', color: '' }, game: { id: 'g', name: '', description: '', status: 'live' } })
  respond(new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } }))
  expect(await pending).toMatchObject({ status: 401 })
  expect(client.session.current).toMatchObject({ kind: 'player', playerId: 'new', token: 'new' })
  expect(await store.load()).toMatchObject({ playerId: 'new' })
})

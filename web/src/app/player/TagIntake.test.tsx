import 'fake-indexeddb/auto'
import { act, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { memoryPlatform, renderPlayer } from '@/features/player/test/renderPlayer'
import { kv } from '@/platform'
import { TagIntake } from './TagIntake'

it('hands off both saved scans when another tab replaces an intent before its navigation commits', async () => {
  const platform = await memoryPlatform()
  const first = JSON.stringify({ baseId: 'first', token: 'one', format: 'url' })
  const second = JSON.stringify({ baseId: 'second', token: 'two', format: 'url' })
  await kv.set('pending-tag', first)
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  const insert = platform.queue.insert.bind(platform.queue)
  vi.spyOn(platform.queue, 'insert').mockImplementation(async row => {
    await insert(row)
    if (row.baseId === 'first') await hold
  })
  try {
    const { services } = await renderPlayer(<TagIntake />, { platform, route: '/map' })
    await waitFor(async () => expect(await services.queue.list()).toMatchObject([{ baseId: 'first' }]))
    await kv.set('pending-tag', second)
    await act(async () => release())
    await waitFor(async () => expect((await services.queue.list()).map(row => row.baseId)).toEqual(['first', 'second']))
    await waitFor(async () => expect(await kv.get('pending-tag')).toBeNull())
  } finally { release(); await kv.remove('pending-tag') }
})

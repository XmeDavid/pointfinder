import 'fake-indexeddb/auto'
import { act, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { memoryPlatform, playerAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import { bindTagJoin, joinIntent, startTagJoin } from './tagJoin'
import { TagIntake } from './TagIntake'

it('captures both scoped joins even when another tab finishes before the first navigation commits', async () => {
  const platform = await memoryPlatform()
  const first = await startTagJoin({ baseId: 'first', token: 'one', format: 'url' })
  await bindTagJoin(first, playerAuth)
  const intent = await joinIntent(first)
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  const insert = platform.queue.insert.bind(platform.queue)
  vi.spyOn(platform.queue, 'insert').mockImplementation(async row => {
    await insert(row)
    if (row.baseId === 'first') await hold
  })
  try {
    const { services } = await renderPlayer(<TagIntake />, { platform, route: { pathname: '/join', state: first } })
    await waitFor(async () => expect(await services.queue.list()).toMatchObject([{ id: intent!.intentId, baseId: 'first', createdAt: new Date(intent!.capturedAt).toISOString() }]))
    const second = await startTagJoin({ baseId: 'second', token: 'two', format: 'url' })
    await bindTagJoin(second, playerAuth)
    await renderPlayer(<TagIntake />, { platform, route: { pathname: '/join', state: second } })
    await waitFor(async () => expect(await joinIntent(second)).toBeNull())
    expect(await joinIntent(first)).not.toBeNull()
    await act(async () => release())
    await waitFor(async () => expect((await services.queue.list()).map(row => row.baseId)).toEqual(['first', 'second']))
    await waitFor(async () => expect(await joinIntent(first)).toBeNull())
  } finally { release() }
})

import { act, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { TagPayload } from '@pointfinder/game-core'
import { renderPlayer } from '@/features/player/test/renderPlayer'
import { startTagJoin, takeFreshTag } from './tagJoin'
import { TagIntake } from './TagIntake'
import * as runtime from '@/platform/runtime'

const native = vi.hoisted(() => ({ scan: undefined as ((tag: TagPayload) => void) | undefined }))
vi.mock('@/platform/nfc', () => ({ listenForTags: async (handler: (tag: TagPayload) => void) => { native.scan = handler; return () => {} } }))

it('queues a fresh native event, not a tag URL restored from history', async () => {
  vi.spyOn(runtime, 'isNativeEntry').mockReturnValue(true)
  const { services } = await renderPlayer(<TagIntake />, { route: '/tag/12345678-1111-2222-3333-123456789abc?t=old' })
  expect(await services.queue.list()).toEqual([])
  act(() => native.scan!({ baseId: 'base', token: 'fresh', format: 'url' }))
  await waitFor(async () => expect(await services.queue.list()).toMatchObject([{ baseId: 'base', proof: { token: 'fresh' } }]))
})

it('lets only the live explicit join take its scan, once, within the capture window', () => {
  const tag = { baseId: 'base', token: 'fresh', format: 'url' as const }
  const abandoned = startTagJoin(tag)
  const current = startTagJoin(tag)
  expect(takeFreshTag(abandoned)).toBeNull()
  expect(takeFreshTag(current)?.tag).toEqual(tag)
  expect(takeFreshTag(current)).toBeNull()
  const expired = startTagJoin(tag)
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 30 * 60_000)
  try { expect(takeFreshTag(expired)).toBeNull() } finally { clock.mockRestore() }
})

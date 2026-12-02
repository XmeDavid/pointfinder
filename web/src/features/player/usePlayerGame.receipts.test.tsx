import { expect, it } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { createServices } from '@/app/player/client'
import { ServicesProvider } from '@/app/player/services'
import { memoryPlatform } from './test/renderPlayer'
import { usePlayerGame } from './usePlayerGame'

it('restores a background submission receipt over a stale snapshot on reopening', async () => {
  const platform = await memoryPlatform()
  const background = await createServices(platform)
  await background.queue.enqueueSubmission({ id: 'original', gameId: 'g1', baseId: 'b1', challengeId: 'c1', answer: '7' })
  expect((await background.queue.sync()).outcomes[0].result).toBe('synced')
  const reopened = await createServices(platform)
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { result } = renderHook(usePlayerGame, { wrapper: ({ children }: { children: ReactNode }) =>
    <QueryClientProvider client={queries}><ServicesProvider services={reopened}>{children}</ServicesProvider></QueryClientProvider> })
  await waitFor(() => expect(result.current.snapshot?.submissions).toMatchObject([{ id: 'sub-original', status: 'correct' }]))
  expect(result.current.logbook?.entries.find(entry => entry.baseId === 'b1')).toMatchObject({ view: { effectiveStatus: 'completed', pendingSync: false } })
  expect(result.current.pending).toEqual([])
})

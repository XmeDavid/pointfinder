import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { useWorkspaceStore } from '@/stores/workspace'
import { createMockGame } from '@/test/factories/game'
import { createMockBase } from '@/test/factories/base'
import { useSetAssignments } from '@/hooks/mutations/useAssignmentMutations'
import GameSettingsPanel from './GameSettingsPanel'
import ReadinessIndicator from './ReadinessIndicator'
import { BaseDetail } from './BaseDetail'

vi.mock('@/components/map/LocationPicker', () => ({ LocationPicker: () => null }))

const ready = { issues: [], totalRules: 20, legacyNote: false, legacyChoiceNote: false }
function mount(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>)
  return client
}
function gate() {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  return { release, pending }
}
afterEach(() => { onlineManager.setOnline(true); useWorkspaceStore.getState().reset() })

it('clears an unavailable pin on its own base without dropping stage or tags', async () => {
  const base = createMockBase({ id: 'base-1', fixedChallengeId: 'unavailable', stageId: 'stage-1', tagIds: ['tag-1'] })
  let sent: Record<string, unknown> | undefined
  server.use(http.get('/api/games/game-1/bases', () => HttpResponse.json([base])),
    http.get('/api/games/game-1/challenges', () => HttpResponse.json([])),
    http.put('/api/games/game-1/bases/base-1', async ({ request }) => {
      sent = await request.json() as Record<string, unknown>
      return HttpResponse.json({ ...base, fixedChallengeId: null })
    }))
  mount(<BaseDetail baseId="base-1" gameId="game-1" />)
  await userEvent.click(await screen.findByRole('button', { name: /clear unavailable pin/i }))
  await waitFor(() => expect(sent).toMatchObject({ stageId: 'stage-1', tagIds: ['tag-1'], name: base.name }))
  expect(sent?.fixedChallengeId ?? null).toBeNull()
})

it('requires a successful fresh online check and a new confirmation to resume', async () => {
  const game = createMockGame({ id: 'g', status: 'ended' })
  let reads = 0, patches = 0
  const reconnect = gate()
  server.use(http.get('/api/games/g', () => HttpResponse.json(game)),
    http.get('/api/games/g/readiness', async () => {
      if (++reads === 1) return new HttpResponse(null, { status: 503 })
      await reconnect.pending
      return HttpResponse.json(ready)
    }), http.patch('/api/games/g/status', () => { patches++; return HttpResponse.json({ ...game, status: 'live' }) }))
  useWorkspaceStore.getState().toggleSettingsPanel()
  const client = mount(<GameSettingsPanel gameId="g" />)
  await userEvent.click(await screen.findByTestId('revert-to-live-btn'))
  const confirm = screen.getByTestId('confirm-state-change-btn')
  try {
    await waitFor(() => expect(reads).toBe(1))
    expect(confirm).toBeDisabled()
    act(() => onlineManager.setOnline(false))
    await userEvent.click(confirm)
    expect(client.getMutationCache().getAll()).toHaveLength(0)
    act(() => onlineManager.setOnline(true))
    await waitFor(() => expect(reads).toBe(2))
    expect(confirm).toBeDisabled()
    reconnect.release()
    await waitFor(() => expect(confirm).toBeEnabled())
    expect(patches).toBe(0)
    await userEvent.click(confirm)
    await waitFor(() => expect(patches).toBe(1))
  } finally { reconnect.release() }
})

it('waits for the draft debounce, save, and readiness response before allowing launch', async () => {
  const gameId = 'draft-launch'
  const base = createMockBase({ id: 'oak', gameId, checkInMethod: 'QR', nfcLinked: false })
  const events: string[] = []
  const recheck = gate()
  server.use(http.get(`/api/games/${gameId}/readiness`, async () => {
    if (events.includes('save')) await recheck.pending
    return HttpResponse.json(ready)
  }), http.get(`/api/games/${gameId}/bases`, () => HttpResponse.json([base])),
  http.put(`/api/games/${gameId}/bases/oak`, () => { events.push('save'); return HttpResponse.json({ ...base, checkInMethod: 'NFC' }) }),
  http.patch(`/api/games/${gameId}/status`, () => { events.push('launch'); return HttpResponse.json({ status: 'live' }) }))
  mount(<><ReadinessIndicator gameId={gameId} gameStatus="setup"/><BaseDetail gameId={gameId} baseId="oak"/></>)
  await screen.findByTestId('go-live-btn')
  await userEvent.click(await screen.findByTestId('base-checkin-method-nfc'))
  try {
    const launch = screen.queryByTestId('go-live-btn')
    if (launch) await userEvent.click(launch)
    await waitFor(() => expect(events).toContain('save'), { timeout: 4000 })
    expect(events).toEqual(['save'])
    expect(screen.queryByTestId('go-live-btn')).not.toBeInTheDocument()
  } finally { recheck.release() }
  await userEvent.click(await screen.findByTestId('go-live-btn'))
  await waitFor(() => expect(events).toEqual(['save', 'launch']))
})

it('blocks only the edited game through its write and the following readiness response', async () => {
  const write = gate(), recheck = gate()
  let started = false, reads = 0
  server.use(http.get('/api/games/:id/readiness', async ({ params }) => {
    if (params.id === 'g' && ++reads > 1) await recheck.pending
    return HttpResponse.json(ready)
  }), http.put('/api/games/g/assignments', async () => {
    started = true; await write.pending; return HttpResponse.json([])
  }))
  function Change() {
    const mutation = useSetAssignments('g')
    return <button onClick={() => mutation.mutate([])}>Save links</button>
  }
  mount(<><div aria-label="edited"><ReadinessIndicator gameId="g" gameStatus="setup" /></div>
    <ReadinessIndicator gameId="other" gameStatus="setup" /><Change /></>)
  const editedLaunch = () => screen.getByLabelText('edited').querySelector('[data-testid="go-live-btn"]')
  try {
    await waitFor(() => expect(screen.getAllByTestId('go-live-btn')).toHaveLength(2))
    await userEvent.click(screen.getByText('Save links'))
    await waitFor(() => expect(started).toBe(true))
    expect(editedLaunch()).toBeNull()
    expect(screen.getByTestId('go-live-btn')).toBeEnabled()
    write.release()
    await waitFor(() => expect(reads).toBeGreaterThan(1))
    expect(editedLaunch()).toBeNull()
    recheck.release()
    await waitFor(() => expect(editedLaunch()).toBeEnabled())
  } finally { write.release(); recheck.release() }
})

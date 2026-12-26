import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { useGameStream } from './useGameStream'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockConnectWebSocket = vi.fn()
const mockDisconnectWebSocket = vi.fn()

vi.mock('@/lib/api/websocket', () => ({
  connectWebSocket: (...args: unknown[]) => mockConnectWebSocket(...args),
  disconnectWebSocket: (...args: unknown[]) => mockDisconnectWebSocket(...args),
}))

vi.mock('@/lib/api/client', () => ({
  getValidAccessToken: vi.fn().mockResolvedValue('test-token'),
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuthStore: {
    getState: () => ({ clearAccessToken: vi.fn() }),
  },
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let queryClient: QueryClient

function wrapper({ children }: { children: React.ReactNode }) {
  return createElement(QueryClientProvider, { client: queryClient }, children)
}

/** Extract the callback arguments passed to connectWebSocket */
function getConnectArgs() {
  const call = mockConnectWebSocket.mock.calls[0]
  return {
    gameId: call[0] as string,
    onMessage: call[1] as (payload: { type: string; data: unknown }) => void,
    onError: call[2] as (message: string) => void,
    onReconnect: call[3] as () => void,
    tokenProvider: call[4] as () => Promise<string | null>,
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useGameStream', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Return a mock client object (connectWebSocket returns the STOMP client)
    mockConnectWebSocket.mockReturnValue({ deactivate: vi.fn() })
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
  })

  // -- Lifecycle -----------------------------------------------------------

  it('connects to WebSocket on mount with the given gameId', () => {
    renderHook(() => useGameStream('game-1'), { wrapper })
    expect(mockConnectWebSocket).toHaveBeenCalledTimes(1)
    expect(mockConnectWebSocket).toHaveBeenCalledWith(
      'game-1',
      expect.any(Function),
      expect.any(Function),
      expect.any(Function),
      expect.any(Function)
    )
  })

  it('does not connect when gameId is undefined', () => {
    renderHook(() => useGameStream(undefined), { wrapper })
    expect(mockConnectWebSocket).not.toHaveBeenCalled()
  })

  it('disconnects on unmount', () => {
    const { unmount } = renderHook(() => useGameStream('game-1'), { wrapper })
    unmount()
    expect(mockDisconnectWebSocket).toHaveBeenCalledTimes(1)
  })

  it('returns null when no error has occurred', () => {
    const { result } = renderHook(() => useGameStream('game-1'), { wrapper })
    expect(result.current).toBeNull()
  })

  it('invalidates quiz reads for the event’s game without caching an attempt payload', () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const write = vi.spyOn(queryClient, 'setQueryData')
    renderHook(() => useGameStream('game-1'), { wrapper })
    act(() => getConnectArgs().onMessage({ type: 'quiz_state_changed', data: { baseId: 'base' } }))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['quizzes', 'game-1', 'base'] })
    expect(write).not.toHaveBeenCalled()
  })

  // -- Error handling ------------------------------------------------------

  it('reports connection error from onError callback', () => {
    const { result } = renderHook(() => useGameStream('game-1'), { wrapper })
    const { onError } = getConnectArgs()

    act(() => {
      onError('Connection lost')
    })

    expect(result.current).toBe('Connection lost')
  })

  it('clears connection error on reconnect', () => {
    const { result } = renderHook(() => useGameStream('game-1'), { wrapper })
    const { onError, onReconnect } = getConnectArgs()

    act(() => {
      onError('Connection lost')
    })
    expect(result.current).toBe('Connection lost')

    act(() => {
      onReconnect()
    })
    expect(result.current).toBeNull()
  })

  // -- Message routing: cache writes ---------------------------------------

  it('prepends activity data to activity feed cache', () => {
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    // Seed the cache
    queryClient.setQueryData(['monitoring', 'activity', 'game-1'], [
      { id: 'old' },
    ])

    act(() => {
      onMessage({ type: 'activity', data: { id: 'new' } })
    })

    const cached = queryClient.getQueryData([
      'monitoring',
      'activity',
      'game-1',
    ]) as unknown[]
    expect(cached).toHaveLength(2)
    expect(cached[0]).toEqual({ id: 'new' })
    expect(cached[1]).toEqual({ id: 'old' })
  })

  it('creates activity feed cache if none exists', () => {
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'activity', data: { id: 'first' } })
    })

    const cached = queryClient.getQueryData([
      'monitoring',
      'activity',
      'game-1',
    ]) as unknown[]
    expect(cached).toEqual([{ id: 'first' }])
  })

  it('activity also invalidates submissions, dashboard and progress', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'activity', data: { id: 'x' } })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['submissions', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'dashboard', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'progress', 'game-1'],
    })
  })

  it('moves one player on a location message and keeps the others', () => {
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()
    const key = ['monitoring', 'locations', 'game-1']
    const ana = { teamId: 't1', playerId: 'ana', lat: 1, lng: 2 }
    const rui = { teamId: 't2', playerId: 'rui', lat: 3, lng: 4 }

    // Nothing to update before the list has loaded.
    act(() => onMessage({ type: 'location', data: ana }))
    expect(queryClient.getQueryData(key)).toBeUndefined()

    // The server sends one player, never the list.
    queryClient.setQueryData(key, [ana, rui])
    act(() => onMessage({ type: 'location', data: { ...ana, lat: 5 } }))
    expect(queryClient.getQueryData(key)).toEqual([rui, { ...ana, lat: 5 }])

    act(() => onMessage({ type: 'location', data: { teamId: 't1', playerId: 'eva', lat: 7, lng: 8 } }))
    expect(queryClient.getQueryData(key)).toHaveLength(3)
  })

  it('replaces leaderboard cache on leaderboard message', () => {
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    const leaderboard = [{ teamId: 't1', score: 100 }]
    act(() => {
      onMessage({ type: 'leaderboard', data: leaderboard })
    })

    expect(
      queryClient.getQueryData(['monitoring', 'leaderboard', 'game-1'])
    ).toEqual(leaderboard)
  })

  it('stores presence data in cache', () => {
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    const presence = { operators: ['op1'] }
    act(() => {
      onMessage({ type: 'presence', data: presence })
    })

    expect(
      queryClient.getQueryData(['monitoring', 'presence', 'game-1'])
    ).toEqual(presence)
  })

  // -- Message routing: invalidations -------------------------------------

  it('invalidates submissions on submission_status', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'submission_status', data: {} })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['submissions', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'dashboard', 'game-1'],
    })
  })

  it('invalidates game queries on game_status', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'game_status', data: {} })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['game', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['games'] })
  })

  it('invalidates entity-specific queries on game_config with entity', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'game_config', data: { entity: 'bases' } })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['bases', 'game-1'],
    })
  })

  it('refreshes the resource library when a game document changes (OW-08)', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'game_config', data: { entity: 'resources', action: 'updated' } })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['game-resources', 'game-1'] })
  })

  it('refreshes server receipts only for the affected base, not the pending submission count', () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    act(() => getConnectArgs().onMessage({ type: 'quiz_state_changed', data: { baseId: 'base-1' } }))
    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['quizzes', 'game-1', 'base-1'] }]])
  })

  it('refreshes bases and the game when another operator changes a stage route (OW-40)', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'game_config', data: { entity: 'stages', action: 'updated' } })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['stages', 'game-1'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['bases', 'game-1'] })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['game', 'game-1'] })
  })

  it('invalidates game query on game_config without entity', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'game_config', data: {} })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['game', 'game-1'],
    })
  })

  it('invalidates notifications on notification message', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'notification', data: {} })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['notifications', 'game-1'],
    })
  })

  it('defensively invalidates dashboard on unknown message type', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onMessage } = getConnectArgs()

    act(() => {
      onMessage({ type: 'some_future_type', data: {} })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'dashboard', 'game-1'],
    })
  })

  // -- Reconnect invalidation ---------------------------------------------

  it('invalidates all snapshot queries on reconnect', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useGameStream('game-1'), { wrapper })
    const { onReconnect } = getConnectArgs()

    act(() => {
      onReconnect()
    })

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'activity', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'locations', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'leaderboard', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['monitoring', 'dashboard', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['submissions', 'game-1'],
    })
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['game', 'game-1'],
    })
  })
})

import { useEffect, useState, useRef, useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { connectWebSocket, disconnectWebSocket } from '@/lib/api/websocket'
import { getValidAccessToken } from '@/lib/api/client'
import type { TeamLocation } from '@/types'

/**
 * Main game WebSocket subscription hook.
 *
 * Connects to the game's STOMP topic on mount and routes incoming messages
 * to React Query cache — either as direct cache writes (high-frequency data)
 * or query invalidations (structural changes).
 *
 * This is a legitimate useEffect location: syncing with an external system.
 *
 * @returns connectionError - null when healthy, error string when WS is degraded
 */
export function useGameStream(gameId: string | undefined): string | null {
  const queryClient = useQueryClient()
  const [connectionError, setConnectionError] = useState<string | null>(null)
  // Guard against stale closure references during reconnect
  const gameIdRef = useRef(gameId)
  useEffect(() => {
    gameIdRef.current = gameId
  })

  const handleMessage = useCallback(
    (payload: { type: string; data: unknown }) => {
      const gid = gameIdRef.current
      if (!gid) return

      switch (payload.type) {
        case 'activity':
          // Prepend to activity feed cache
          queryClient.setQueryData(
            ['monitoring', 'activity', gid],
            (old: unknown[] | undefined) =>
              old ? [payload.data, ...old] : [payload.data]
          )
          // Also invalidate submissions and the aggregated views
          queryClient.invalidateQueries({ queryKey: ['submissions', gid] })
          queryClient.invalidateQueries({
            queryKey: ['monitoring', 'dashboard', gid],
          })
          queryClient.invalidateQueries({
            queryKey: ['monitoring', 'progress', gid],
          })
          break

        case 'quiz_state_changed': {
          const base = (payload.data as { baseId?: unknown } | null)?.baseId
          if (typeof base === 'string') void queryClient.invalidateQueries({ queryKey: ['quizzes', gid, base] })
          break
        }

        case 'location':
          // One player's newest position; everyone else keeps theirs. Before the
          // list has loaded there is nothing to update, and the load brings it.
          queryClient.setQueryData<TeamLocation[]>(['monitoring', 'locations', gid], (old) => {
            const moved = payload.data as TeamLocation
            return old && [...old.filter((row) => row.playerId !== moved.playerId), moved]
          })
          break

        case 'leaderboard':
          // Replace leaderboard cache wholesale
          queryClient.setQueryData(
            ['monitoring', 'leaderboard', gid],
            payload.data
          )
          break

        case 'submission_status':
          // Submission review decision — invalidate submission list
          queryClient.invalidateQueries({ queryKey: ['submissions', gid] })
          queryClient.invalidateQueries({
            queryKey: ['monitoring', 'dashboard', gid],
          })
          break

        case 'game_status':
          // Game lifecycle change — invalidate game queries
          queryClient.invalidateQueries({ queryKey: ['game', gid] })
          queryClient.invalidateQueries({ queryKey: ['games'] })
          break

        case 'game_config':
          // Entity-level config change — invalidate by entity type if known
          {
            const entity = (payload.data as Record<string, unknown>)?.entity
            if (entity === 'resources') {
              // Game documents live under their own key (OW-08).
              queryClient.invalidateQueries({ queryKey: ['game-resources', gid] })
            } else if (entity && typeof entity === 'string') {
              queryClient.invalidateQueries({ queryKey: [entity, gid] })
              if (entity === 'quizzes') void queryClient.invalidateQueries({ queryKey: ['challenges', gid] })
              if (entity === 'stages') {
                // A stage is a route (OW-40): its changes renumber bases and move the route lock.
                queryClient.invalidateQueries({ queryKey: ['bases', gid] })
                queryClient.invalidateQueries({ queryKey: ['game', gid] })
              }
            } else {
              queryClient.invalidateQueries({ queryKey: ['game', gid] })
            }
          }
          break

        case 'notification':
          queryClient.invalidateQueries({
            queryKey: ['notifications', gid],
          })
          break

        case 'presence':
          // Operator presence — store in cache for health indicator
          queryClient.setQueryData(
            ['monitoring', 'presence', gid],
            payload.data
          )
          break

        default:
          // Unknown type — defensive invalidation of core monitoring queries
          queryClient.invalidateQueries({
            queryKey: ['monitoring', 'dashboard', gid],
          })
          break
      }
    },
    [queryClient]
  )

  const handleError = useCallback((message: string) => {
    setConnectionError(message)
  }, [])

  const handleReconnect = useCallback(() => {
    const gid = gameIdRef.current
    if (!gid) return
    // Clear error state — we're back online
    setConnectionError(null)
    void queryClient.invalidateQueries({ queryKey: ['quizzes', gid] })
    void queryClient.invalidateQueries({ queryKey: ['challenges', gid] })
    // Invalidate all snapshot-superseded queries so React Query refetches
    queryClient.invalidateQueries({ queryKey: ['monitoring', 'activity', gid] })
    queryClient.invalidateQueries({
      queryKey: ['monitoring', 'locations', gid],
    })
    queryClient.invalidateQueries({
      queryKey: ['monitoring', 'leaderboard', gid],
    })
    queryClient.invalidateQueries({
      queryKey: ['monitoring', 'dashboard', gid],
    })
    queryClient.invalidateQueries({ queryKey: ['submissions', gid] })
    queryClient.invalidateQueries({ queryKey: ['game', gid] })
  }, [queryClient])

  const tokenProvider = useCallback(async (): Promise<string | null> => {
    // getValidAccessToken() already checks JWT expiry and refreshes
    // proactively when the token is within 60s of expiry. No need to
    // force-clear — that was causing unnecessary token rotations and
    // race conditions with concurrent HTTP refreshes.
    return getValidAccessToken()
  }, [])

  useEffect(() => {
    if (!gameId) return

    const connection = connectWebSocket(
      gameId,
      handleMessage,
      handleError,
      handleReconnect,
      tokenProvider
    )

    return () => {
      disconnectWebSocket(connection)
    }
  }, [gameId, handleMessage, handleError, handleReconnect, tokenProvider])

  return connectionError
}

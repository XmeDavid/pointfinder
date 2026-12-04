import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ApiError } from '@pointfinder/api'
import { gameCache } from '@/platform'

function transient(error: unknown) {
  return error instanceof ApiError && error.retryable && ![401, 403, 404, 410].includes(error.status)
}

export function playerResource<T>(client: QueryClient, kind: string, gameId: string, owner: string) {
  const key = [kind, gameId, owner]
  const live = client.getQueryState<T>(key)
  if (live?.error && !transient(live.error)) return undefined
  return live?.data ?? client.getQueryData<T | null>(['disk', ...key]) ?? undefined
}

export function useGameResource<T>(kind: 'gameData' | 'snapshot', gameId: string | null, owner: string | null, fetcher: () => Promise<T>, version: (value: T) => number, maySave = () => true) {
  const queries = useQueryClient()
  const key = [kind, gameId, owner]
  const diskKey = ['disk', ...key]
  const storageKey = `${kind === 'gameData' ? 'data' : kind}:${owner}:${gameId}`
  const enabled = !!owner && !!gameId
  const disk = useQuery({ queryKey: diskKey, enabled, networkMode: 'always', retry: false,
    queryFn: async () => (await gameCache.load<T>(storageKey).catch(() => null))?.snapshot ?? null })
  const live = useQuery({ queryKey: key, enabled, retry: false, staleTime: kind === 'gameData' ? 60_000 : 15_000,
    queryFn: async () => {
      let value: T
      try { value = await fetcher() } catch (error) {
        if (error instanceof ApiError && [401, 403, 404, 410].includes(error.status)) {
          await queries.cancelQueries({ queryKey: diskKey, exact: true })
          queries.setQueryData(key, null)
          queries.setQueryData(diskKey, null)
          await gameCache.clear(storageKey).catch(() => {})
        }
        throw error
      }
      const stateVersion = version(value)
      const newest = async () => {
        const hit = await gameCache.load<T>(storageKey).catch(() => null)
        return hit && hit.stateVersion > stateVersion ? hit.snapshot : value
      }
      return maySave() ? gameCache.save(storageKey, stateVersion, value).catch(newest) : newest()
    } })
  const denied = !!live.error && !transient(live.error)
  const data = denied ? undefined : live.data ?? disk.data ?? undefined
  return { data, refreshingCache: !!disk.data && !live.data && live.isFetching, fromCache: !!data && (!live.data || !!live.error || live.isPaused), isLoading: !data && (disk.isLoading || live.isLoading),
    error: data ? null : live.error ?? disk.error, refetch: live.refetch }
}

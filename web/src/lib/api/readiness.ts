import { onlineManager, type MutationFilters, type QueryClient } from '@tanstack/react-query'
import apiClient from './client'
import { dirtyQuizKeys, hasSetupDraft, quizDraftIndex, useDraftStore } from '@/features/build/drafts/draftStore'
import { useAuthStore } from '@/lib/auth/store'

export const readinessTargets = {
  alreadyLive: 'command', activeGameLimit: 'personalGames', orgLiveLimit: 'orgGames', scheduledStart: 'recheck',
  noBases: 'bases', nfcUnlinked: 'base', locationPlan: 'base', coordinates: 'base', radius: 'base', overlap: 'base',
  noTeams: 'teams', challengeCount: 'challenges', invalidAssignment: 'base', invalidPin: 'base', invalidLink: 'assignment', routeDependency: 'route',
  gameVariable: 'team', challengeVariable: 'challenge', variableReference: 'challenge',
  locationUnassigned: 'challenge', assignmentPool: 'base',
} as const

export type ReadinessCode = keyof typeof readinessTargets
export interface ReadinessIssue {
  code: ReadinessCode
  entityId: string | null
  params: Record<string, string>
}

export interface GameReadiness {
  issues: ReadinessIssue[]
  totalRules: number
  legacyNote: boolean
  legacyChoiceNote: boolean
}

export const readinessKey = (gameId: string) => ['game', gameId, 'readiness'] as const
export const readinessLifetime = 60_000

export function setupWrites(gameId: string): MutationFilters {
  return { predicate: mutation => mutation.meta?.setupGameId === gameId }
}

export function canLaunch(client: QueryClient, gameId: string) {
  const state = client.getQueryState<GameReadiness>(readinessKey(gameId))
  const drafts = useDraftStore.getState()
  const account = useAuthStore.getState().user?.id
  const index = client.getQueryState<string[]>(quizDraftIndex(account, gameId, dirtyQuizKeys(drafts, account, gameId)).queryKey)
  return index?.status === 'success' && index.fetchStatus === 'idle' && !index.isInvalidated && index.data?.length === 0 &&
    onlineManager.isOnline() && !hasSetupDraft(drafts, account, gameId) &&
    client.isMutating(setupWrites(gameId)) === 0 &&
    state?.status === 'success' && state.fetchStatus === 'idle' && !state.isInvalidated &&
    Date.now() - state.dataUpdatedAt < readinessLifetime && state.data?.issues.length === 0
}

export async function getReadiness(gameId: string, signal: AbortSignal) {
  const { data } = await apiClient.get<GameReadiness>(`/games/${gameId}/readiness`, { signal })
  if (!Array.isArray(data?.issues) || !Number.isInteger(data.totalRules) || data.totalRules < 1 ||
      !data.issues.every(issue => issue && Object.hasOwn(readinessTargets, issue.code) && issue.params)) {
    throw new Error('Unsupported readiness response')
  }
  return data
}

export function setupWriteOptions(client: QueryClient, gameId: string) {
  const query = { queryKey: readinessKey(gameId) }
  return {
    meta: { setupGameId: gameId },
    onSettled: async () => {
      await client.cancelQueries(query)
      await client.invalidateQueries(query)
    },
  }
}

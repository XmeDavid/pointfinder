import type { QueryClient } from '@tanstack/react-query'
import apiClient from './client'

export const readinessTargets = {
  alreadyLive: 'command', activeGameLimit: 'personalGames', orgLiveLimit: 'orgGames', scheduledStart: 'recheck',
  noBases: 'bases', nfcUnlinked: 'base', locationPlan: 'base', coordinates: 'base', radius: 'base', overlap: 'base',
  noTeams: 'teams', challengeCount: 'challenges', invalidAssignment: 'base', invalidLink: 'assignment', routeDependency: 'route',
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

export async function getReadiness(gameId: string, signal: AbortSignal) {
  const { data } = await apiClient.get<GameReadiness>(`/games/${gameId}/readiness`, { signal })
  if (!Array.isArray(data?.issues) || !Number.isInteger(data.totalRules) || data.totalRules < 1 ||
      !data.issues.every(issue => issue && Object.hasOwn(readinessTargets, issue.code) && issue.params)) {
    throw new Error('Unsupported readiness response')
  }
  return data
}

export function invalidateSetupResource(client: QueryClient, gameId: string, resource: string, ...detail: string[]) {
  return Promise.all([
    client.invalidateQueries({ queryKey: [resource, gameId, ...detail] }),
    client.invalidateQueries({ queryKey: readinessKey(gameId) }),
  ])
}

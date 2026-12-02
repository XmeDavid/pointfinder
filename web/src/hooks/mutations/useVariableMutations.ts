import { invalidateSetupResource } from '@/lib/api/readiness'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { teamVariablesApi } from '@/lib/api/team-variables'
import type { TeamVariablesBulkRequest } from '@/lib/api/team-variables'

export function useSaveGameVariables(gameId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['variables', 'game'],
    mutationFn: (body: TeamVariablesBulkRequest) =>
      teamVariablesApi.saveGameVariables(gameId, body),
    onSuccess: () => {
      invalidateSetupResource(qc, gameId, 'variables')
    },
  })
}

export function useSaveChallengeVariables(gameId: string, challengeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['variables', 'challenge'],
    mutationFn: (body: TeamVariablesBulkRequest) =>
      teamVariablesApi.saveChallengeVariables(gameId, challengeId, body),
    onSuccess: () => {
      invalidateSetupResource(qc, gameId, 'variables', 'challenge', challengeId)
    },
  })
}

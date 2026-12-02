import { invalidateSetupResource } from '@/lib/api/readiness'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { challengesApi } from '@/lib/api/challenges'
import type { CreateChallengeDto } from '@/lib/api/challenges'

export function useCreateChallenge(gameId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['challenge', 'create'],
    mutationFn: (dto: Omit<CreateChallengeDto, 'gameId'>) =>
      challengesApi.create({ ...dto, gameId }),
    onSuccess: () => invalidateSetupResource(qc, gameId, 'challenges'),
  })
}

export function useUpdateChallenge(gameId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['challenge', 'update'],
    mutationFn: ({ challengeId, dto }: { challengeId: string; dto: Partial<CreateChallengeDto> }) =>
      challengesApi.update(challengeId, { ...dto, gameId }),
    onSuccess: () => invalidateSetupResource(qc, gameId, 'challenges'),
  })
}

export function useDeleteChallenge(gameId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (challengeId: string) => challengesApi.delete(challengeId, gameId),
    onSuccess: () => invalidateSetupResource(qc, gameId, 'challenges'),
  })
}

export function useReorderChallenges(gameId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (ids: string[]) => challengesApi.reorder(gameId, ids),
    onSuccess: () => invalidateSetupResource(qc, gameId, 'challenges'),
  })
}

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { gamesApi } from '@/lib/api/games'
import type { CreateGameDto, GameImportData } from '@/lib/api/games'
import type { Game, GameStatus } from '@/types'
import { canLaunch, readinessKey, setupWriteOptions } from '@/lib/api/readiness'
import { dirtyQuizKeys, quizDraftIndex, useDraftStore } from '@/features/build/drafts/draftStore'
import { useAuthStore } from '@/lib/auth/store'

export function useCreateGame() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['game', 'create'],
    mutationFn: (dto: CreateGameDto) => gamesApi.create(dto),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['games'] }),
  })
}

export function useUpdateGame(gameId: string) {
  const qc = useQueryClient()
  return useMutation({
    ...setupWriteOptions(qc, gameId),
    mutationKey: ['game', 'update'],
    mutationFn: (dto: Partial<CreateGameDto>) => {
      const current = qc.getQueryData<Game>(['game', gameId])
      const merged: Partial<CreateGameDto> = current
        ? {
            name: current.name,
            description: current.description,
            startDate: current.startDate ?? undefined,
            endDate: current.endDate ?? undefined,
            uniformAssignment: current.uniformAssignment,
            enforceBaseOrder: current.enforceBaseOrder,
            broadcastEnabled: current.broadcastEnabled,
            tileSource: current.tileSource,
            unlockTrigger: current.unlockTrigger,
            defaultCheckInMethod: current.defaultCheckInMethod,
            defaultCheckInRadiusM: current.defaultCheckInRadiusM,
            ...dto,
          }
        : dto
      return gamesApi.update(gameId, merged)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['bases', gameId] })
      qc.invalidateQueries({ queryKey: ['game', gameId] })
      qc.invalidateQueries({ queryKey: ['games'] })
    },
  })
}

/** Keep a practice game as a normal game. Invalidates the game and the list. */
export function useKeepGame() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['game', 'keep'],
    mutationFn: (id: string) => gamesApi.keep(id),
    onSuccess: (game) => {
      qc.setQueryData(['game', game.id], game)
      qc.invalidateQueries({ queryKey: ['games'] })
      qc.invalidateQueries({ queryKey: ['game', game.id] })
    },
  })
}

export function useDeleteGame() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => gamesApi.delete(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['games'] }),
  })
}

function useStatusOptions(gameId: string) {
  const qc = useQueryClient()
  return {
    mutationKey: ['game', 'status'],
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['bases', gameId] })
      qc.invalidateQueries({ queryKey: ['game', gameId] })
      qc.invalidateQueries({ queryKey: ['games'] })
    },
  }
}

export function useUpdateGameStatus(gameId: string) {
  return useMutation({
    ...useStatusOptions(gameId),
    mutationFn: ({ status, resetProgress }: { status: Exclude<GameStatus, 'live'>; resetProgress?: boolean }) =>
      gamesApi.updateStatus(gameId, status, resetProgress),
  })
}

export function useLaunchGame(gameId: string) {
  const client = useQueryClient()
  return useMutation({
    ...useStatusOptions(gameId),
    networkMode: 'always',
    retry: false,
    mutationFn: async () => {
      const account = useAuthStore.getState().user?.id
      const dirty = dirtyQuizKeys(useDraftStore.getState(), account, gameId)
      await client.fetchQuery({ ...quizDraftIndex(account, gameId, dirty), staleTime: 0 })
      if (!canLaunch(client, gameId)) throw new Error('Fresh online readiness required')
      return gamesApi.updateStatus(gameId, 'live')
    },
    onError: () => client.invalidateQueries({ queryKey: readinessKey(gameId) }),
  })
}

export function useImportGame() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (importData: GameImportData) => gamesApi.importGame(importData),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['games'] }),
  })
}

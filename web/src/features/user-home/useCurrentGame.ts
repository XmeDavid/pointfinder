import { useQuery } from '@tanstack/react-query'
import { useAuth, useServices } from '@/app/player/services'

/** The game this device is in as a player, with fresher facts from its snapshot when there are any. */
export function useCurrentGame() {
  const player = useAuth()
  const { client } = useServices()
  const gameId = player.kind === 'player' ? player.gameId : null
  const { data } = useQuery({
    queryKey: ['snapshot', gameId],
    queryFn: () => client.api.player.snapshot(gameId!),
    enabled: !!gameId,
  })
  if (player.kind !== 'player') return null
  return {
    name: data?.game.name ?? player.gameName,
    team: data?.team.name ?? player.teamName,
    status: data?.game.status ?? player.gameStatus,
    progress: data?.progress,
  }
}

import { useWorkspaceContext } from '@/stores/workspaceContext'
import type { Game } from '@/types'
import { useTourStore } from './store'

/** Whether to offer the guided first game: an empty personal workspace whose organizer never started or skipped it. */
export function useWelcomeOffer(games: Game[] | undefined): boolean {
  const personal = useWorkspaceContext((s) => s.active.type === 'personal')
  // Nothing until the server's rows are in: a card that flashes and vanishes
  // for an organizer who already skipped is worse than a late one.
  const hydrated = useTourStore((s) => s.progressHydrated)
  const progress = useTourStore((s) => s.progress['first-game'])
  const running = useTourStore((s) => s.activeScenario === 'first-game')
  return personal && games?.length === 0 && hydrated && !progress && !running
}

import type { BaseStatus } from '@/types'

/** What a base pin can say. The first five are a team's progress; the rest are setup and access. */
export type BasePinState =
  | 'not_visited'
  | 'checked_in'
  | 'submitted'
  | 'completed'
  | 'rejected'
  | 'ready'
  | 'unlinked'
  | 'locked'
  | 'hidden'

export const basePinStateOf = (status: BaseStatus): BasePinState => status

/** The pin's outline in a 32 by 40 box, its tip at (16, 39). */
export const basePinPath = 'M16 39c-.7 0-1.3-.3-1.8-.9C8.7 31.4 3 24.5 3 16a13 13 0 0 1 26 0c0 8.5-5.7 15.4-11.2 22.1-.5.6-1.1.9-1.8.9Z'
/** Head width in pixels; a pin is a quarter taller than it is wide. */
export const pinWidths = { sm: 24, md: 32, lg: 40 }

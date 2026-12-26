/**
 * Where things stand on the board picture, in percent of its width and height. Printed by
 * `artifacts/mascot-3d/scripts/site_board.py` when it renders the picture, so both always match.
 */
export const BOARD_ASPECT = 2.07

export type StopId = 'town' | 'forest' | 'camp' | 'summit'

export interface Stop {
  id: StopId
  pin: [number, number]
  team: [number, number]
  /** Which of the three answers is right. */
  answer: 0 | 1 | 2
  /** The trail from here to the next stop, as an SVG path. */
  trail?: string
}

/** The four places, in the order the trail passes them. */
export const STOPS: Stop[] = [
  { id: 'town', pin: [17.67, 69.43], team: [12.45, 70.8], answer: 1, trail: 'M17.67 69.43 L50 69.43' },
  { id: 'forest', pin: [50, 69.43], team: [44.87, 70.8], answer: 0, trail: 'M50 69.43 L82.33 69.43' },
  { id: 'camp', pin: [82.33, 69.43], team: [77.29, 70.8], answer: 1, trail: 'M82.33 69.43 C84.5 50 79 37 65.09 36.34' },
  { id: 'summit', pin: [65.09, 36.34], team: [60.34, 37.54], answer: 2 },
]

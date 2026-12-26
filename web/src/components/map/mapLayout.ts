/** Pixel box relative to the map's top-left corner. */
export interface Box { x: number; y: number; w: number; h: number }
/** A box tied to a place, so it can be moved with the map without asking its owner again. */
export interface AnchoredBox extends Box { lng: number; lat: number }

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Close enough to decide what fits without measuring every name in the DOM. */
const textWidth = (text: string, px: number, max: number) => Math.min(max, text.length * px * 0.56 + 14)

export interface PlacedPin { id: string; x: number; y: number; width: number; label: string; selected?: boolean; priority: number }

export const pinBox = ({ x, y, width }: Pick<PlacedPin, 'x' | 'y' | 'width'>): Box =>
  ({ x: x - width / 2, y: y - width * 1.25, w: width, h: width * 1.25 })

export const labelBox = ({ x, y, label, selected }: PlacedPin): Box => {
  const w = textWidth(label, selected ? 12 : 11, selected ? 192 : 128)
  return { x: x - w / 2, y: y + 3, w, h: 20 }
}

/** The pins whose names fit. The selected name always shows; others give way to pins, flags and more urgent names. */
export function visibleLabels(pins: PlacedPin[], avoid: Box[] = []): Set<string> {
  const heads = pins.map((pin) => ({ id: pin.id, box: pinBox(pin) }))
  const taken = [...avoid]
  const shown = new Set<string>()
  const order = [...pins].sort((a, b) => Number(!!b.selected) - Number(!!a.selected) || b.priority - a.priority)
  for (const pin of order) {
    const box = labelBox(pin)
    if (!pin.selected && (taken.some((other) => overlaps(box, other)) || heads.some((head) => head.id !== pin.id && overlaps(box, head.box)))) continue
    taken.push(box)
    shown.add(pin.id)
  }
  return shown
}

/** Many pins on top of each other: draw them small until the organizer zooms in. */
export function isCrowded(points: { x: number; y: number }[]): boolean {
  const covered = points.filter((a, i) => points.some((b, j) => i !== j && Math.abs(a.x - b.x) < 24 && Math.abs(a.y - b.y) < 30))
  return points.length > 8 && covered.length > points.length / 3
}

export const FLAG_HEIGHT = 22
const POLES = [16, 42, 68]

export interface FlagInput { id: string; x: number; y: number; text: string }
export interface Flag { id: string; side: 'left' | 'right'; pole: number; named: boolean; box: Box }

/**
 * Gives every team flag the free spot nearest its position; one with no room keeps its colour and drops its name.
 * Where it can, a flag also turns away from the edges, and then from the names of bases.
 */
export function placeFlags(flags: FlagInput[], avoid: Box[], names: Box[] = [], edges: Box[] = []): Flag[] {
  const taken = [...avoid]
  return flags.map(({ id, x, y, text }) => {
    const w = textWidth(text, 12, 150) + 8
    const free = POLES.flatMap((pole) => (['right', 'left'] as const).map((side) => (
      { id, side, pole, named: true, box: { x: side === 'right' ? x : x - w, y: y - pole - FLAG_HEIGHT, w, h: FLAG_HEIGHT } }
    ))).filter((spot) => !taken.some((other) => overlaps(spot.box, other)))
    const inside = free.filter((s) => !edges.some((edge) => overlaps(s.box, edge)))
    const spot: Flag = inside.find((s) => !names.some((name) => overlaps(s.box, name))) ?? inside[0] ?? free[0]
      ?? { id, side: 'right', pole: POLES[0], named: false, box: { x, y: y - POLES[0] - FLAG_HEIGHT, w: 18, h: FLAG_HEIGHT } }
    taken.push(spot.box)
    return spot
  })
}

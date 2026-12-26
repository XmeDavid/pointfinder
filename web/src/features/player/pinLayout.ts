export interface PinPoint {
  id: string
  /** Screen position of the tip. */
  x: number
  y: number
  label: string
  selected?: boolean
}

export type PinLook = 'named' | 'plain' | 'small'

interface Box { left: number; right: number; top: number; bottom: number }

const hits = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const head = (p: PinPoint, width: number): Box => ({ left: p.x - width / 2, right: p.x + width / 2, top: p.y - width * 1.25, bottom: p.y })

/**
 * Keeps a crowded map readable. Points come in order of importance: each keeps its name when nothing
 * more important, and no other pin, is in the way; a pin that would sit on another one shrinks.
 * The selected point always keeps its name.
 */
export function layoutPins(points: PinPoint[]): Record<string, PinLook> {
  const looks: Record<string, PinLook> = {}
  const heads = points.map((p) => head(p, p.selected ? 40 : 32))
  const names: Box[] = []
  points.forEach((p, i) => {
    const width = Math.min(p.label.length * 6.4 + 16, p.selected ? 192 : 128)
    const name = { left: p.x - width / 2, right: p.x + width / 2, top: p.y + 2, bottom: p.y + 24 }
    const covered = heads.some((h, j) => j < i && hits(h, heads[i]!)) || names.some((n) => hits(n, heads[i]!))
    const free = !!p.label && !names.some((n) => hits(n, name)) && !heads.some((h, j) => j !== i && hits(h, name))
    if (p.selected || (free && !covered)) {
      looks[p.id] = 'named'
      names.push(name)
    } else looks[p.id] = covered ? 'small' : 'plain'
  })
  return looks
}

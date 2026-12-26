export interface TrailPosition {
  lat: number
  lng: number
}
export type Point = [x: number, y: number]

export const TRAIL_BOX = { width: 320, height: 120 }
const EDGE = { x: 26, top: 30, bottom: 14 }
/** A long, thin trail may be widened this much; beyond that the drawing would stop looking like the place. */
const MAX_STRETCH = 2

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Drops points that would sit on top of one already kept, so sixty bases stay a drawing and not a blot. */
function spread(points: Point[], gap: number): Point[] {
  return points.reduce<Point[]>((kept, point) => (kept.some((other) => distance(other, point) < gap) ? kept : [...kept, point]), [])
}

/** A walk from the first point that does not cross itself more than it must. */
function walk(points: Point[]): Point[] {
  if (points.length < 3) return points
  const left = [...points]
  const path = [left.shift()!]
  while (left.length) {
    const here = path[path.length - 1]
    let next = 0
    for (let i = 1; i < left.length; i++) if (distance(here, left[i]) < distance(here, left[next])) next = i
    path.push(...left.splice(next, 1))
  }
  // 2-opt: undo the crossings a nearest-first walk leaves behind.
  for (let improved = true, round = 0; improved && round < 12; round++) {
    improved = false
    for (let i = 0; i < path.length - 2; i++) {
      for (let j = i + 2; j < path.length; j++) {
        const after = path[j + 1]
        const before = distance(path[i], path[i + 1]) + (after ? distance(path[j], after) : 0)
        const swapped = distance(path[i], path[j]) + (after ? distance(path[i + 1], after) : 0)
        if (swapped < before - 0.01) {
          path.splice(i + 1, j - i, ...path.slice(i + 1, j + 1).reverse())
          improved = true
        }
      }
    }
  }
  return path
}

/** Places bases in the drawing's box, north up, in walking order. */
export function trailPoints(positions: readonly TrailPosition[]): Point[] {
  const { width, height } = TRAIL_BOX
  const middle: Point = [width / 2, (EDGE.top + height - EDGE.bottom) / 2 + 8]
  if (!positions.length) return []
  const flat = Math.cos((positions.reduce((sum, p) => sum + p.lat, 0) / positions.length) * (Math.PI / 180))
  const raw = positions.map<Point>(({ lat, lng }) => [lng * flat, -lat])
  const xs = raw.map((p) => p[0])
  const ys = raw.map((p) => p[1])
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const spanX = Math.max(...xs) - minX
  const spanY = Math.max(...ys) - minY
  // Bases within a few metres of each other are one place.
  if (Math.max(spanX, spanY) < 0.00005) return [middle]
  const fitX = (width - 2 * EDGE.x) / (spanX || Number.EPSILON)
  const fitY = (height - EDGE.top - EDGE.bottom) / (spanY || Number.EPSILON)
  const scaleX = Math.min(fitX, fitY * MAX_STRETCH)
  const scaleY = Math.min(fitY, fitX * MAX_STRETCH)
  const placed = raw.map<Point>(([x, y]) => [
    middle[0] + (x - minX - spanX / 2) * scaleX,
    (EDGE.top + height - EDGE.bottom) / 2 + (y - minY - spanY / 2) * scaleY,
  ])
  // West first, so the same bases give the same walk in whatever order they arrive.
  placed.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  return walk(spread(placed, positions.length > 24 ? 13 : 9))
}

/** A soft curve through every point (Catmull-Rom as cubic Béziers). */
export function trailPath(points: readonly Point[]): string {
  if (points.length < 2) return ''
  const n = (value: number) => Number(value.toFixed(1))
  return points.slice(1).reduce((d, end, i) => {
    const start = points[i]
    const before = points[i - 1] ?? start
    const after = points[i + 2] ?? end
    const c1: Point = [start[0] + (end[0] - before[0]) / 6, start[1] + (end[1] - before[1]) / 6]
    const c2: Point = [end[0] - (after[0] - start[0]) / 6, end[1] - (after[1] - start[1]) / 6]
    return `${d}C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(end[0])} ${n(end[1])}`
  }, `M${n(points[0][0])} ${n(points[0][1])}`)
}

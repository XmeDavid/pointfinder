import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { GameTrail } from './GameTrail'
import { TRAIL_BOX, trailPath, trailPoints } from './gameTrailShape'

const ring = (count: number) => Array.from({ length: count }, (_, i) => ({
  lat: 40.08 + Math.sin(i * 2.4) * 0.004 * (1 + (i % 5)),
  lng: -8.86 + Math.cos(i * 2.4) * 0.006 * (1 + (i % 7)),
}))

describe('GameTrail', () => {
  it('draws the same trail for the same bases, whatever order they arrive in', () => {
    const bases = ring(8)
    expect(trailPoints(bases)).toHaveLength(8)
    expect(trailPath(trailPoints(bases))).toBe(trailPath(trailPoints([...bases].reverse())))
  })

  it.each([1, 2, 8, 60])('keeps %i bases inside the picture', (count) => {
    const points = trailPoints(ring(count))
    expect(points.length).toBeGreaterThan(0)
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(TRAIL_BOX.width)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(TRAIL_BOX.height)
    }
  })

  it('puts north above south and treats bases on one spot as one place', () => {
    const [west, east] = trailPoints([{ lat: 40.1, lng: -8.9 }, { lat: 40, lng: -8.8 }])
    expect(west[1]).toBeLessThan(east[1])
    expect(trailPoints([{ lat: 40, lng: -8 }, { lat: 40, lng: -8 }])).toHaveLength(1)
  })

  it('shows a friendly blank for a game without bases', () => {
    render(<GameTrail positions={[]} status="setup" />)
    const drawing = screen.getByTestId('game-trail')
    expect(drawing).toHaveAttribute('data-pins', '0')
    expect(drawing.querySelectorAll('path').length).toBeGreaterThan(1)
  })
})

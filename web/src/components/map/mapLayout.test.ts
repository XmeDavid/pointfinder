import { describe, expect, it } from 'vitest'
import { isCrowded, pinBox, placeFlags, visibleLabels, type PlacedPin } from './mapLayout'

const pin = (id: string, x: number, y: number, extra: Partial<PlacedPin> = {}): PlacedPin =>
  ({ id, x, y, width: 32, label: 'Mill bridge', priority: 0, ...extra })

describe('names of bases', () => {
  it('all show when there is room', () => {
    expect(visibleLabels([pin('a', 0, 0), pin('b', 200, 0)]).size).toBe(2)
  })

  it('give way to each other, the most urgent one first', () => {
    expect([...visibleLabels([pin('a', 0, 0), pin('b', 50, 0, { priority: 2 })])]).toEqual(['b'])
  })

  it('give way to other pins and to team flags', () => {
    expect(visibleLabels([pin('a', 0, 0), pin('b', 0, 50)]).has('a')).toBe(false)
    expect(visibleLabels([pin('a', 0, 0)], [{ x: -10, y: 5, w: 40, h: 20 }]).size).toBe(0)
  })

  it('never hide the selected one', () => {
    const shown = visibleLabels([pin('a', 0, 0, { selected: true }), pin('b', 0, 50), pin('c', 10, 0, { priority: 9 })], [{ x: -50, y: 0, w: 100, h: 40 }])
    expect(shown.has('a')).toBe(true)
    expect(shown.has('c')).toBe(false)
  })
})

it('calls a map crowded only when many pins cover each other', () => {
  const spread = Array.from({ length: 20 }, (_, i) => ({ x: i * 60, y: 0 }))
  expect(isCrowded(spread)).toBe(false)
  expect(isCrowded(spread.map(({ x }) => ({ x: x / 6, y: 0 })))).toBe(true)
  expect(isCrowded([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toBe(false)
})

describe('team flags', () => {
  const touch = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

  it('keep clear of pins and of each other', () => {
    const base = pinBox({ x: 10, y: 0, width: 32 })
    const flags = placeFlags([1, 2, 3].map((n) => ({ id: `t${n}`, x: 0, y: 0, text: 'Kingfishers' })), [base])
    expect(flags.every((flag) => flag.named && !touch(flag.box, base))).toBe(true)
    expect(flags.some((a, i) => flags.some((b, j) => i < j && touch(a.box, b.box)))).toBe(false)
  })

  it('keep their colour but drop the name where nothing fits', () => {
    const [flag] = placeFlags([{ id: 't1', x: 0, y: 0, text: 'Kingfishers' }], [{ x: -300, y: -300, w: 600, h: 600 }])
    expect(flag.named).toBe(false)
  })
  it('turn away from a covered edge, yet keep the name when it is covered on both sides', () => {
    const edge = { x: 40, y: -1000, w: 1000, h: 2000 }
    expect(placeFlags([{ id: 't1', x: 0, y: 0, text: 'Kingfishers' }], [], [{ x: -80, y: -300, w: 80, h: 300 }], [edge])[0].side).toBe('left')
    expect(placeFlags([{ id: 't1', x: 500, y: 0, text: 'Kingfishers' }], [], [], [edge])[0].named).toBe(true)
  })
})

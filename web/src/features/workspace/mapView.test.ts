import { expect, it } from 'vitest'
import { freeMapArea } from './mapView'

const map = new DOMRect(0, 0, 1440, 900)

it('leaves out the bar above and the panel beside the map', () => {
  expect(freeMapArea(map, [new DOMRect(0, 0, 1440, 56), new DOMRect(12, 68, 432, 820)]))
    .toEqual({ left: 444, top: 56, right: 1440, bottom: 900 })
})

it('measures from the map itself and ignores what is not shown', () => {
  expect(freeMapArea(new DOMRect(60, 0, 800, 600), [new DOMRect(500, 0, 360, 600), new DOMRect()]))
    .toEqual({ left: 0, top: 0, right: 440, bottom: 600 })
})

it('has no free part under a full-height phone sheet', () => {
  expect(freeMapArea(new DOMRect(0, 0, 390, 844), [new DOMRect(0, 0, 390, 844)])).toBeNull()
})

it('keeps the strip above a lowered phone sheet', () => {
  expect(freeMapArea(new DOMRect(0, 0, 390, 844), [new DOMRect(0, 0, 390, 60), new DOMRect(0, 405, 390, 439)]))
    .toEqual({ left: 0, top: 60, right: 390, bottom: 405 })
})

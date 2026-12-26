import { describe, expect, it } from 'vitest'
import { parsePlace } from './parsePlace'

const lisbon = { lat: 38.7223, lng: -9.1393 }

describe('parsePlace', () => {
  it.each([
    ['plain numbers', '38.7223, -9.1393'],
    ['brackets', '(38.7223, -9.1393)'],
    ['a space', ' 38.7223 -9.1393 '],
    ['decimal commas', '38,7223 -9,1393'],
    ['decimal commas with a semicolon', '38,7223; -9,1393'],
    ['a geo address', 'geo:38.7223,-9.1393?z=16'],
    ['a map view', 'https://www.google.com/maps/@38.7223,-9.1393,15z'],
    ['a pin, not the view around it', 'https://www.google.com/maps/place/Mill/@38.7,-9.1,17z/data=!3m1!4b1!4m6!3d38.7223!4d-9.1393'],
    ['a search', 'https://www.google.com/maps/search/?api=1&query=38.7223%2C-9.1393'],
    ['a typed place', 'https://www.google.com/maps/place/38.7223,+-9.1393'.replace('+', '')],
    ['OpenStreetMap', 'https://www.openstreetmap.org/#map=16/38.7223/-9.1393'],
    ['an OpenStreetMap marker', 'https://www.openstreetmap.org/?mlat=38.7223&mlon=-9.1393#map=12/38/-9'],
    ['Apple Maps', 'https://maps.apple.com/?ll=38.7223,-9.1393&q=Mill'],
  ])('reads %s', (_, text) => expect(parsePlace(text)).toEqual(lisbon))

  it('reads degrees, minutes and seconds', () => {
    const at = parsePlace(`38°43'20.3"N 9°08'21.5"W`)
    expect(at).toMatchObject({ lat: expect.closeTo(38.72231, 4), lng: expect.closeTo(-9.13931, 4) })
  })

  it.each(['', 'Lisbon', '38.7223', '95, 10', '0, 0', '12 May 2026', 'https://example.org/a/b'])('does not guess from %j', (text) => {
    expect(parsePlace(text)).toBeNull()
  })

  it('says when a short link hides the place', () => {
    expect(parsePlace('https://maps.app.goo.gl/AbCdEf123')).toBe('short-link')
  })
})

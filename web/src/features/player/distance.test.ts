import { expect, it } from 'vitest'
import { formatDistance } from './distance'

it('rounds like a person would and follows the language', () => {
  expect(formatDistance(83, 'en')).toMatch(/^\d+\sm$/)
  expect(formatDistance(1234, 'en')).toMatch(/^1\.2\skm$/)
  expect(formatDistance(1234, 'de')).toMatch(/^1,2\skm$/)
})

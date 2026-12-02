import { describe, expect, it } from 'vitest'
import { csvRow } from './csv'

describe('csvRow', () => {
  it.each(['=', '+', '-', '@', '\t', '\r'])('prefixes text starting with %j', prefix => {
    expect(csvRow([`${prefix}Team`])).toBe(`"'${prefix}Team"`)
  })

  it('distinguishes numbers from numeric-looking strings', () => {
    expect(csvRow([-5, '-5', 0, 1.5])).toBe(`-5,"'-5",0,1.5`)
  })

  it('keeps commas, quotes and line breaks inside their original cells', () => {
    expect(csvRow(['@Team, "North"\r\nScout', ''])).toBe(`"'@Team, ""North""\r\nScout",""`)
  })

  it('leaves text unchanged when the first character does not need a prefix', () => {
    expect(csvRow(['A+B', ' =Team', "'@Team"])).toBe(`"A+B"," =Team","'@Team"`)
  })
})

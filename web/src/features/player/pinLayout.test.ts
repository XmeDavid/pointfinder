import { expect, it } from 'vitest'
import { layoutPins } from './pinLayout'

const at = (id: string, x: number, y: number) => ({ id, x, y, label: 'A name of some length' })

it('names every pin when there is room', () => {
  expect(layoutPins([at('a', 100, 100), at('b', 300, 100), at('c', 100, 300)])).toEqual({ a: 'named', b: 'named', c: 'named' })
})

it('lets the more important pin keep its name and drops the one that would cover it', () => {
  expect(layoutPins([at('next', 100, 100), at('other', 160, 100)])).toEqual({ next: 'named', other: 'plain' })
})

it('always names the selected pin', () => {
  const crowd = [at('a', 100, 300), at('above', 100, 100), at('below', 100, 135)]
  expect(layoutPins([{ ...crowd[1]!, selected: true }, crowd[0]!, crowd[2]!]).above).toBe('named')
})

it('shrinks a pin that sits on another one', () => {
  expect(layoutPins([at('next', 100, 100), at('other', 110, 98)])).toEqual({ next: 'named', other: 'small' })
})

it('never writes a name over another pin', () => {
  expect(layoutPins([at('a', 100, 300), at('above', 100, 100), at('below', 100, 135)]).above).toBe('plain')
})

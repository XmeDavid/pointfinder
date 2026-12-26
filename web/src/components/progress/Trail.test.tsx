import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Trail } from './Trail'

it('names every stop with its state and marks the current one', () => {
  render(<Trail label="Setup" stateLabels={{ done: 'done', current: 'now', todo: 'to do', locked: 'locked' }}
    stops={[{ id: 'a', label: 'Bases', state: 'done' }, { id: 'b', label: 'Challenges', state: 'current' }, { id: 'c', label: 'Teams', state: 'todo' }]} />)
  const stops = screen.getAllByRole('listitem')
  expect(stops).toHaveLength(3)
  expect(stops[0]).toHaveTextContent('Bases, done')
  expect(stops[1]).toHaveAttribute('aria-current', 'step')
})

it('lets a stop bring its own marker instead of the number', () => {
  render(<Trail label="Trail" stateLabels={{ done: 'done', current: 'now', todo: 'to do', locked: 'locked' }} stops={[{ id: 'a', label: 'Oak tree', state: 'done', marker: <span data-testid="pin" /> }, { id: 'b', label: 'Mill', state: 'todo' }]} />)
  const [first, second] = screen.getAllByRole('listitem')
  expect(first).toContainElement(screen.getByTestId('pin'))
  expect(first).not.toHaveTextContent('1')
  expect(second).toHaveTextContent('2')
})

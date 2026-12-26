import { afterEach, expect, it } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router-dom'
import { PlayerTour, usePlayerTour } from './PlayerTour'

afterEach(() => act(() => usePlayerTour.getState().close()))

it('starts from the settings, plays on the map and ends when the map is left', () => {
  render(<MemoryRouter initialEntries={['/settings']}><PlayerTour /><Link to="/map">Map</Link><Link to="/inbox">Inbox</Link></MemoryRouter>)
  act(() => usePlayerTour.getState().start())
  fireEvent.click(screen.getByText('Map'))
  expect(screen.getByRole('dialog', { name: 'Your game, at a glance' })).toBeInTheDocument()
  fireEvent.click(screen.getByText('Inbox'))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

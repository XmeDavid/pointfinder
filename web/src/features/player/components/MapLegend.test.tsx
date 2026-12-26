import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { MapLegend } from './MapLegend'

it('leaves the map free until it is asked for, then stays until it is closed', () => {
  render(<MapLegend credits={[{ name: 'OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' }]} />)
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Legend' }))
  expect(screen.getByRole('list')).toBeVisible()
  expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['Not visited', 'Checked in', 'Answered', 'Done', 'Try again'])
  expect(screen.getByRole('link', { name: '© OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
  fireEvent.click(screen.getByRole('button', { name: 'Hide legend' }))
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})

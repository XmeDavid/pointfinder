import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ListDetailLayout } from './ListDetailLayout'
import { SlideDrawer } from './SlideDrawer'

it('shows the list or the chosen item, with a named way back', async () => {
  const onBack = vi.fn()
  const pane = (selected: boolean) => (
    <ListDetailLayout heading="2 bases" action={<button>New base</button>} list={<p>all bases</p>} selected={selected} onBack={onBack} backLabel="All bases">
      <p>one base</p>
    </ListDetailLayout>
  )
  const { rerender } = render(pane(false))
  expect(screen.getByText('all bases')).toBeInTheDocument()
  expect(screen.queryByText('one base')).not.toBeInTheDocument()
  rerender(pane(true))
  expect(screen.queryByText('all bases')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'New base' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'All bases' }))
  expect(onBack).toHaveBeenCalled()
})

it('is a panel beside the map, not a dialog over it', async () => {
  const onClose = vi.fn()
  render(<><button>map</button><SlideDrawer open onClose={onClose} title="Settings">content</SlideDrawer></>)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'map' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalled()
})

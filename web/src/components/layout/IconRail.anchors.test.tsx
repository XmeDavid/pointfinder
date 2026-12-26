import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IconRail } from './IconRail'
import { useWorkspaceStore } from '@/stores/workspace'

// Signing out reaches the account store too; these tests never do.
vi.mock('@/app/player/services', () => ({ useServices: () => ({ account: { session: { current: { kind: 'none' } } } }) }))

function renderRail() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <IconRail />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('IconRail tutorial anchors', () => {
  beforeEach(() => useWorkspaceStore.getState().reset())

  it('labels every mode button on both the desktop rail and the mobile bar', () => {
    renderRail()
    for (const mode of ['build', 'command', 'review']) {
      // one in the desktop rail, one in the mobile tab bar
      expect(screen.getAllByTestId(`mode-${mode}`)).toHaveLength(2)
    }
    // OW-32: results are reached from Monitor, not from the mode navigation.
    expect(screen.queryByTestId('mode-results')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('mode-build')[0]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByTestId('mode-command')[0]).toHaveAttribute('aria-pressed', 'false')
  })
})

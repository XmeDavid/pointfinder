import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import { createQuota } from '@/test/msw/handlers/workspaces'
import { QuotaSummary } from './QuotaSummary'

beforeEach(async () => { await i18n.changeLanguage('en') })

it('distinguishes loading, an error with retry, and an empty response', async () => {
  const query = { data: null, isError: false, isLoading: true, refetch: vi.fn() }
  const { rerender } = render(<QuotaSummary query={query} />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading')
  rerender(<QuotaSummary query={{ ...query, isLoading: false, isError: true }} />)
  await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Retry' }))
  expect(query.refetch).toHaveBeenCalledOnce()
  rerender(<QuotaSummary query={{ ...query, isLoading: false }} />)
  expect(screen.getByText('No quota information is available for this workspace.')).toBeVisible()
})

it('distinguishes a zero limit, unlimited storage, and an unmeasured per-game limit', () => {
  const quota = createQuota()
  const data = { ...quota, limits: { ...quota.limits, maxActiveGames: 0, maxPlayersPerGame: 50 },
    usage: { ...quota.usage, currentActiveGames: 0, currentResourceStorageBytes: 1536 } }
  render(<QuotaSummary query={{ data, isError: false, isLoading: false, refetch: vi.fn() }} />)
  expect(screen.getByText('0 of 0 used')).toBeVisible()
  expect(screen.getByText('At limit')).toBeVisible()
  expect(screen.getByText('1.5 KiB used · unlimited')).toBeVisible()
  expect(screen.getByText('50')).toBeVisible()
  expect(screen.queryByText('Members')).toBeNull()
})

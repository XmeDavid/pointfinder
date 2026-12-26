import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, it } from 'vitest'
import { server } from '@/test/msw/server'
import { GuestRejoinButton } from './GuestRejoinButton'

it('requires a reason, shows an issuance error, then displays a private code until expiry', async () => {
  let calls = 0
  server.use(http.post('/api/games/g/players/p/rejoin-code', async ({ request }) => {
    expect(await request.json()).toEqual({ reason: 'Replacement phone' })
    if (++calls === 1) return HttpResponse.json({}, { status: 400 })
    return HttpResponse.json({ code: 'TEST-ISSUED', expiresAt: new Date(Date.now() + 350).toISOString() })
  }))
  render(<GuestRejoinButton gameId="g" playerId="p" name="Scout" />)
  await userEvent.click(screen.getByRole('button', { name: 'Give a rejoin code' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Rejoin code for Scout' }))
  const submit = dialog.getByRole('button', { name: 'Give a rejoin code' })
  expect(submit).toBeDisabled()
  await userEvent.type(dialog.getByLabelText('Reason'), 'Replacement phone')
  await userEvent.click(submit)
  expect(await dialog.findByRole('alert')).toHaveTextContent('Could not issue')
  await userEvent.click(submit)
  expect(await dialog.findByText('TEST-ISSUED')).toBeVisible()
  expect(await dialog.findByText(/This code has expired/)).toBeVisible()
  expect(dialog.queryByText('TEST-ISSUED')).not.toBeInTheDocument()
})

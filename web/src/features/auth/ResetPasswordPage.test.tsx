import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { ResetPasswordPage } from './ResetPasswordPage'

const sent = vi.fn()

async function save(password: string) {
  sent.mockClear()
  server.use(http.post('/api/auth/reset-password', async ({ request }) => {
    sent(await request.json())
    return HttpResponse.json({ role: 'operator' })
  }))
  render(
    <MemoryRouter initialEntries={['/reset-password/reset-token']}>
      <Routes><Route path="/reset-password/:token" element={<ResetPasswordPage />} /></Routes>
    </MemoryRouter>,
  )
  const user = userEvent.setup()
  await user.type(screen.getByLabelText(/^New password/), password)
  await user.type(screen.getByLabelText(/^Confirm password/), password)
  // Past the browser's own length check, which would stop the form first.
  fireEvent.submit(screen.getByRole('button', { name: 'Save new password' }).closest('form')!)
}

describe('ResetPasswordPage', () => {
  it('says what a password needs before anyone types one', () => {
    render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
    expect(screen.getByText('At least 8 characters, one uppercase letter and one digit.')).toBeInTheDocument()
  })

  it('keeps a seven-character password from being sent', async () => {
    await save('Seven77')
    expect(await screen.findByText('Password must be at least 8 characters')).toBeInTheDocument()
    expect(sent).not.toHaveBeenCalled()
  })

  it('saves an eight-character password', async () => {
    await save('Eight888')
    expect(await screen.findByText('Password changed')).toBeInTheDocument()
    expect(sent).toHaveBeenCalledWith({ token: 'reset-token', password: 'Eight888' })
  })
})

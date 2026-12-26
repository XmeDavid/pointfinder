import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { CodeField } from './CodeField'
import { EntryField, EntryFrame, EntryLink, EntryWay } from './EntryFrame'

function Code({ start = '', error }: { start?: string; error?: string }) {
  const [code, setCode] = useState(start)
  return <CodeField id="code" label="Team code" value={code} onChange={setCode} hint="Eight characters" error={error} />
}

describe('EntryFrame', () => {
  it('has one title, leads back and home, and offers the neighbouring pages', () => {
    render(
      <MemoryRouter>
        <EntryFrame scene="signin" title="Sign in" back={{ to: '/join' }} ways={<EntryWay ask="New here?"><EntryLink to="/register">Create account</EntryLink></EntryWay>}>
          <EntryField id="email" label="Email" hint="Yours" />
        </EntryFrame>
      </MemoryRouter>,
    )
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/join')
    expect(screen.getByRole('link', { name: 'PointFinder' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Create account' })).toHaveAttribute('href', '/register')
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Yours')
  })
})

describe('CodeField', () => {
  it('drops spaces and dashes while typing', async () => {
    render(<Code />)
    await userEvent.type(screen.getByLabelText('Team code'), 'k7q-f 2mxa')
    expect(screen.getByLabelText('Team code')).toHaveValue('k7qf2mxa')
  })

  it.each([
    ['https://pointfinder.pt/join?code=K7QF2MXA', 'K7QF2MXA'],
    ['https://pointfinder.pt/live/ABC234', 'ABC234'],
  ])('takes the code out of a pasted link: %s', async (link, code) => {
    render(<Code />)
    await userEvent.click(screen.getByLabelText('Team code'))
    await userEvent.paste(link)
    expect(screen.getByLabelText('Team code')).toHaveValue(code)
  })

  it('keeps the cursor where someone fixes a letter', async () => {
    render(<Code start="ABCD" />)
    const input = screen.getByLabelText<HTMLInputElement>('Team code')
    await userEvent.type(input, 'x', { initialSelectionStart: 1, initialSelectionEnd: 2 })
    expect(input).toHaveValue('AxCD')
    expect(input.selectionStart).toBe(2)
  })

  it('says what is wrong with the code in place of the hint', () => {
    render(<Code error="No team has this code" />)
    expect(screen.getByLabelText('Team code')).toBeInvalid()
    expect(screen.getByLabelText('Team code')).toHaveAccessibleDescription('No team has this code')
    expect(screen.queryByText('Eight characters')).not.toBeInTheDocument()
  })
})

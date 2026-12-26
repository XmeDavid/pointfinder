import { expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { renderPlayer } from '@/features/player/test/renderPlayer'
import { TeamCodeField } from './TeamCodeField'

function Where() {
  const { pathname, search } = useLocation()
  return <p data-testid="where">{pathname + search}</p>
}

it.each([[' ab 12 ', '/join?code=ab%2012'], ['', '/join']])('carries the code "%s" to the join page', async (code, target) => {
  await renderPlayer(<><TeamCodeField /><Where /></>, { auth: null, route: '/dashboard' })
  if (code) await userEvent.type(screen.getByLabelText('Join with a code'), code)
  await userEvent.click(screen.getByRole('button', { name: 'Join' }))
  expect(screen.getByTestId('where')).toHaveTextContent(target)
})

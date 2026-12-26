import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { CodeField } from './CodeField'
import { EntryField, EntryFrame, EntryLink, EntryWay } from './EntryFrame'

const meta: Meta<typeof EntryFrame> = {
  title: 'Core/Entry/EntryFrame',
  component: EntryFrame,
  parameters: { layout: 'fullscreen' },
  decorators: [(Story) => <MemoryRouter><Story /></MemoryRouter>],
}
export default meta
type Story = StoryObj<typeof EntryFrame>

const ways = (
  <>
    <EntryWay ask="New here?"><EntryLink to="/register">Create account</EntryLink></EntryWay>
    <EntryWay ask="Playing a game?"><EntryLink to="/join">I have a team code</EntryLink></EntryWay>
  </>
)

export const Form: Story = {
  args: {
    scene: 'signin', title: 'Sign in', intro: 'For everyone who makes and runs games.', ways,
    children: <>
      <EntryField id="story-email" label="Email" type="email" />
      <EntryField id="story-password" label="Password" type="password" hint="At least 8 characters, one uppercase letter and one digit." />
      <Alert>Invalid email or password</Alert>
      <Button size="lg" className="h-12 text-base">Sign in</Button>
    </>,
  },
}

function Code({ error }: { error?: string }) {
  const [code, setCode] = useState('K7QF2MXA')
  return <CodeField id="story-code" label="Team code" value={code} onChange={setCode} hint="A rejoin code works here too." error={error} />
}

export const TeamCode: Story = { args: { scene: 'join', title: 'Join your team', intro: 'Type the code from your organizer.', ways, children: <Code /> } }
export const WrongCode: Story = { args: { ...TeamCode.args, children: <Code error="That code doesn't match any team." /> } }
export const NothingToFill: Story = { args: { scene: 'lost', title: 'No page here', intro: 'This address leads nowhere.', ways, children: <Button size="lg" className="h-12 text-base">Back to the start</Button> } }

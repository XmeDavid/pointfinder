import type { Meta, StoryObj } from '@storybook/react-vite'
import { BasePin } from '@/components/map/BasePin'
import { Trail, type TrailStop } from './Trail'

const stops: TrailStop[] = [
  { id: 'place', label: 'Place your bases', hint: '8 on the map', state: 'done' },
  { id: 'challenges', label: 'Write the challenges', hint: '2 bases still need one', state: 'current' },
  { id: 'teams', label: 'Add the teams', state: 'todo' },
  { id: 'live', label: 'Go live', hint: 'Opens when everything above is done', state: 'locked' },
]

const meta: Meta<typeof Trail> = {
  title: 'Core/Progress/Trail',
  component: Trail,
  args: { stops, label: 'Setup', stateLabels: { done: 'done', current: 'now', todo: 'to do', locked: 'locked' } },
}
export default meta
type Story = StoryObj<typeof Trail>

export const Vertical: Story = {}
export const Horizontal: Story = { args: { orientation: 'horizontal' } }
/** A stop can bring its own marker, here the pin of the base it stands for. */
export const WithPins: Story = { args: { stops: [
  { id: 'mill', label: 'The old mill', state: 'done', marker: <BasePin state="completed" size="sm" /> },
  { id: 'oak', label: 'Oak tree', state: 'todo', marker: <BasePin state="not_visited" size="sm" /> },
] } }

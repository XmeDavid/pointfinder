import type { Meta, StoryObj } from '@storybook/react-vite'
import { BasePin } from './BasePin'
import type { BasePinState } from './basePinState'

const states: BasePinState[] = ['not_visited', 'checked_in', 'submitted', 'completed', 'rejected', 'ready', 'unlinked', 'locked', 'hidden']

const meta: Meta<typeof BasePin> = {
  title: 'Core/Map/BasePin',
  component: BasePin,
  args: { state: 'checked_in', label: 'Mill bridge' },
  argTypes: { state: { control: 'select', options: states } },
}
export default meta
type Story = StoryObj<typeof BasePin>

export const Playground: Story = {}

export const EveryState: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-6 rounded-lg bg-[var(--pf-color-surface-map)] p-8">
      {states.map((state) => <BasePin key={state} state={state} label={state.replace('_', ' ')} />)}
      <BasePin state="ready" text="3" label="third on the route" />
      <BasePin state="checked_in" text="4/6" progress={4 / 6} waiting={2} label="live, two waiting" />
      <BasePin state="completed" selected label="Selected with a long name that is cut" />
      <BasePin state="completed" dimmed label="other stage" />
      <BasePin state="completed" size="sm" />
    </div>
  ),
}

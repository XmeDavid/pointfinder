import type { Meta, StoryObj } from '@storybook/react-vite'
import { dataColors } from '@/generated/colorValues'
import { TeamFlag } from './TeamFlag'

const meta: Meta<typeof TeamFlag> = {
  title: 'Core/Map/TeamFlag',
  component: TeamFlag,
  args: { name: 'Kingfishers', color: dataColors.sky },
}
export default meta
type Story = StoryObj<typeof TeamFlag>

export const Playground: Story = {}

export const EveryState: Story = {
  render: () => (
    <div className="flex items-end gap-40 rounded-lg bg-[var(--pf-color-surface-map)] px-40 py-8">
      <TeamFlag name="Kingfishers" color={dataColors.sky} />
      <TeamFlag name="Night Owls" color={dataColors.violet} side="left" height={64} />
      <TeamFlag name="Pathfinders" color={dataColors.red} age="11 min" />
      <TeamFlag name="A team with a very long name indeed" color={dataColors.yellow} />
      <TeamFlag name="No room for a name" color={dataColors.lime} named={false} />
    </div>
  ),
}

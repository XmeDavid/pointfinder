import type { Meta, StoryObj } from '@storybook/react-vite'
import { GameTrail } from './GameTrail'

const scatter = (count: number) => Array.from({ length: count }, (_, i) => ({
  lat: 40.08 + Math.sin(i * 2.4) * 0.004 * Math.sqrt(i + 1),
  lng: -8.86 + Math.cos(i * 2.4) * 0.006 * Math.sqrt(i + 1),
}))

const meta: Meta<typeof GameTrail> = {
  title: 'Core/Map/GameTrail',
  component: GameTrail,
  args: { positions: scatter(8), status: 'live', className: 'w-80 rounded-lg' },
}
export default meta
type Story = StoryObj<typeof GameTrail>

export const Playground: Story = {}

export const EverySize: Story = {
  render: () => (
    <div className="grid max-w-4xl grid-cols-2 gap-4">
      {[0, 1, 2, 8, 20, 60].map((count) => <GameTrail key={count} positions={scatter(count)} status={count > 8 ? 'ended' : count ? 'live' : 'setup'} className="rounded-lg" />)}
    </div>
  ),
}

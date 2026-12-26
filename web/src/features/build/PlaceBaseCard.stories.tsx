import type { Meta, StoryObj } from '@storybook/react-vite'
import { PlaceBaseCard } from './PlaceBaseCard'

const meta: Meta<typeof PlaceBaseCard> = {
  title: 'Features/Build/PlaceBaseCard',
  component: PlaceBaseCard,
  decorators: [(Story) => <div className="w-[22rem] rounded-xl border border-border bg-card"><Story /></div>],
  args: { first: true, spot: null, onFound: () => {}, onPlace: () => {} },
}
export default meta
type Story = StoryObj<typeof PlaceBaseCard>

export const FirstBase: Story = {}
export const AnotherBase: Story = { args: { first: false, onCancel: () => {} } }
export const SpotFound: Story = { args: { spot: { lat: 38.7223, lng: -9.1393 } } }

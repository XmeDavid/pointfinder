import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReadinessCode } from '@/lib/api/readiness'
import { ReadinessPanel } from './ReadinessPanel'
import { readinessSteps } from './readinessSteps'

const check = (code: ReadinessCode, label: string, entityId = 'oak') => ({ label, passed: false, issue: { code, entityId, params: { name: label } } })
const findings = [
  check('challengeCount', 'Add challenges until every base has one (2 of 4).'),
  ...['Old mill', 'Chapel', 'Oak tree', 'Bridge'].map((name) => check('nfcUnlinked', `Link an NFC tag to ${name}.`, name)),
]
const full = { bases: 4, challenges: 2, teams: 3, tags: 4 }
const nothing = () => {}

const meta: Meta<typeof ReadinessPanel> = {
  title: 'Features/Build/ReadinessPanel',
  component: ReadinessPanel,
  decorators: [(Story) => <div className="w-[22rem] rounded-xl border border-border bg-card"><Story /></div>],
  args: {
    status: 'ready', steps: readinessSteps(findings, full), blockers: findings, legacyNote: false, expanded: true, launching: false,
    onToggle: nothing, onOpenStep: nothing, onOpenCheck: nothing, onRetry: nothing, onGoLive: nothing,
  },
}
export default meta
type Story = StoryObj<typeof ReadinessPanel>

export const SomethingLeft: Story = {}
export const Folded: Story = { args: { expanded: false } }
export const UnderAnEditor: Story = { args: { compact: true } }
export const EmptyGame: Story = {
  args: {
    steps: readinessSteps([check('noBases', 'Add the first base to the map.')], { bases: 0, challenges: 0, teams: 0, tags: 0 }),
    blockers: [check('noBases', 'Add the first base to the map.')],
  },
}
export const Ready: Story = { args: { steps: readinessSteps([], full), blockers: [] } }
export const LaunchFailed: Story = { args: { steps: readinessSteps([], full), blockers: [], launchError: 'Game changed; check setup again' } }
export const Checking: Story = { args: { status: 'loading', blockers: [] } }
export const Unavailable: Story = { args: { status: 'error', blockers: [] } }
export const Outdated: Story = { args: { status: 'stale', blockers: [] } }

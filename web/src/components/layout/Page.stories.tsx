import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { MemoryRouter } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { PageHeader } from './PageHeader'
import { PageRow, PageSection } from './PageSection'
import { PageTabs } from './PageTabs'

const meta: Meta = {
  title: 'Core/Layout/Page',
  decorators: [(Story) => <MemoryRouter><div className="mx-auto max-w-6xl"><Story /></div></MemoryRouter>],
}
export default meta
type Story = StoryObj

function Page() {
  const [tab, setTab] = useState<'general' | 'billing'>('general')
  return (
    <>
      <PageHeader title="Your account" intro="One sentence says what this page is for." back={{ to: '/', label: 'Home' }} actions={<Button className="h-11">Main action</Button>} />
      <PageTabs tabs={[{ value: 'general', label: 'General' }, { value: 'billing', label: 'Billing' }]} value={tab} onChange={setTab}>
        <PageSection title="About you" hint="What this group is, beside the thing itself.">
          <PageRow label="Name" action={<Button variant="ghost" className="-mr-3 h-11">Change</Button>}>Ana Lopes</PageRow>
          <PageRow label="Email">a-very-long-address-that-has-to-wrap-somewhere@example-organization.test</PageRow>
        </PageSection>
        <PageSection title="Without a sheet" sheet={false}><p>Children that bring their own surface.</p></PageSection>
      </PageTabs>
    </>
  )
}

export const Everything: Story = { render: () => <Page /> }

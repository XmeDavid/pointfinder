import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '@/components/ui/button'
import { ListDetailLayout } from './ListDetailLayout'
import { SlideDrawer } from './SlideDrawer'

const bases = ['Old mill', 'Chapel on the hill', 'The very long name of the bridge behind the old railway station']

/** The working panel of the workspace: docked beside the map, a sheet on a phone. */
function Workspace({ start = null }: { start?: string | null }) {
  const [open, setOpen] = useState(true)
  const [chosen, setChosen] = useState<string | null>(start)
  return (
    <div className="relative h-[640px] overflow-hidden bg-muted [--workspace-top:0.75rem]">
      <Button className="absolute right-3 top-3" variant="outline" onClick={() => setOpen(true)}>Open the panel</Button>
      <SlideDrawer open={open} onClose={() => setOpen(false)} title="Bases" peekable>
        <ListDetailLayout heading="3 bases" action={<Button className="min-h-11">New base</Button>} selected={!!chosen}
          onBack={() => setChosen(null)} backLabel="All bases"
          list={<div className="p-2">{bases.map((name) => (
            <button key={name} type="button" className="block min-h-15 w-full truncate rounded-lg px-3 text-left hover:bg-muted" onClick={() => setChosen(name)}>{name}</button>
          ))}</div>}>
          <p className="p-4">{chosen}</p>
        </ListDetailLayout>
      </SlideDrawer>
    </div>
  )
}

const meta: Meta<typeof Workspace> = { title: 'Core/Layout/WorkspacePanel', component: Workspace, parameters: { layout: 'fullscreen' } }
export default meta
type Story = StoryObj<typeof Workspace>

export const List: Story = {}
export const Item: Story = { args: { start: bases[2] } }

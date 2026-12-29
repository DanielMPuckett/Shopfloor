import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { ItemChip, ItemOriginLine } from '@components/items/ItemChip'
import { ITEM_TYPES } from '@components/items/itemTypes'

/** One item, looking the same in every tool. The icon and name say what it is; the lamp says its state. */
const meta: Meta<typeof ItemChip> = { title: 'Tools/ItemChip', component: ItemChip, parameters: { layout: 'padded' } }
export default meta
type Story = StoryObj<typeof ItemChip>

export const Default: Story = { args: { item: { id: '1', type: 'capture', name: 'greenhouse.pcapng' } } }
export const OpensTheItem: Story = { args: { item: { id: '1', type: 'finding', name: 'Open admin page', state: 'failed' }, onOpen: () => {} } }
export const EveryState: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {(['waiting', 'running', 'done', 'needs-you', 'failed'] as const).map((state) => (
        <ItemChip key={state} item={{ id: state, type: 'test-run', name: `Test run, ${state}`, state }} />
      ))}
    </div>
  )
}
export const EveryType: Story = {
  render: () => (
    <div className="flex max-w-3xl flex-wrap gap-3">
      {Object.entries(ITEM_TYPES).map(([type, { label }]) => (
        <ItemChip key={type} item={{ id: type, type, name: label }} />
      ))}
      <ItemChip item={{ id: 'own', type: 'my-own-type', name: 'A type you named' }} />
    </div>
  )
}
export const WhereItCameFrom: Story = {
  render: () => <ItemOriginLine origin={{ tool: 'Packet analyzer', madeBy: 'you', at: '5 min ago' }} onOpenTool={() => {}} />
}

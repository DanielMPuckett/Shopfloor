import type { Meta, StoryObj } from '@storybook/react-vite'
import { SendToMenu } from '@components/tools/SendToMenu'

/** The one way to pass an item to another tool. It lists only tools that accept the item's type. */
const meta: Meta<typeof SendToMenu> = {
  title: 'Tools/SendToMenu',
  component: SendToMenu,
  args: {
    item: { id: '1', type: 'circuit', name: 'Greenhouse node' },
    tools: [
      { id: 'a', name: 'Circuit simulator', accepts: ['circuit'] },
      { id: 'b', name: 'Board layout editor', accepts: ['circuit', 'project-files'] },
      { id: 'c', name: 'Packet analyzer', accepts: ['capture', 'host'] }
    ],
    onSend: () => {}
  }
}
export default meta
type Story = StoryObj<typeof SendToMenu>

export const Default: Story = {}
export const NothingAcceptsIt: Story = { args: { item: { id: '2', type: 'video', name: 'Screen recording' } } }

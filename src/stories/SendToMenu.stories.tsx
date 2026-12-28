import type { Meta, StoryObj } from '@storybook/react-vite'
import { ALL_TOOLS } from './prototypes/toolDocs'
import { SendToMenu } from '@components/tools/SendToMenu'

/** The one way to pass an item to another tool. Tools that open the item come first; the rest get it as a task. */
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
export const NothingOpensIt: Story = { args: { item: { id: '2', type: 'video', name: 'Screen recording' } } }
/** A task goes to every tool, so the menu shows the likely ones and a search over the rest. */
export const EveryTool: Story = {
  args: { item: { id: '3', type: 'task', name: 'Greenhouse node drops its connection' }, tools: ALL_TOOLS, currentToolId: 'packet-analyzer' }
}

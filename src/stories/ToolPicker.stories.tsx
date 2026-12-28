import type { Meta, StoryObj } from '@storybook/react-vite'
import { ToolPicker } from '@components/tools/ToolPicker'
import { ALL_TOOLS } from './prototypes/toolDocs'

/** Search over every tool. Used by Send to, and when a tool is added to a pipeline. */
const meta: Meta<typeof ToolPicker> = {
  title: 'Tools/ToolPicker',
  component: ToolPicker,
  args: {
    open: true,
    title: 'Add a tool after Packet analyzer',
    tools: ALL_TOOLS,
    suggestedIds: ALL_TOOLS.find((t) => t.id === 'packet-analyzer')?.worksWith,
    onOpenChange: () => {},
    onPick: () => {}
  }
}
export default meta
type Story = StoryObj<typeof ToolPicker>

export const Default: Story = {}
export const NothingSuggested: Story = { args: { title: 'Add a tool', suggestedIds: undefined } }

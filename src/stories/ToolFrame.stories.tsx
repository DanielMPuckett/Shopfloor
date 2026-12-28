import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Button } from '@components/ui/Button'
import { ToolFrame } from '@components/tools/ToolFrame'
import { ResultBar } from '@components/tools/ResultBar'

/** The frame every tool sits in: header, result, left list, main area and right details. */
const meta: Meta<typeof ToolFrame> = {
  title: 'Tools/ToolFrame',
  component: ToolFrame,
  parameters: { layout: 'fullscreen' },
  decorators: [(Story) => <div className="h-dvh"><Story /></div>]
}
export default meta
type Story = StoryObj<typeof ToolFrame>

export const Full: Story = {
  args: {
    name: 'Tool name',
    workingOn: { id: '1', type: 'task', name: 'The task it is working on' },
    actions: <Button size="sm">Main action</Button>,
    history: [{ at: '10:42', text: 'What happened last' }],
    result: <ResultBar state="done" reason="The measured result, in one sentence." />,
    side: <p className="p-4 text-sm">Things to pick from</p>,
    details: <p className="p-4 text-sm">Details of the selected thing</p>,
    children: <p className="p-5">The main area</p>
  }
}
export const Canvas: Story = { args: { name: 'Canvas tool', canvas: true, children: null } }
export const MainAreaOnly: Story = { args: { name: 'Simple tool', children: <p className="p-5">The main area</p> } }

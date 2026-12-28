import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Handoff } from './prototypes/Handoff'
import { PacketAnalyzer } from './prototypes/PacketAnalyzer'
import { SchematicEditor } from './prototypes/SchematicEditor'
import { OTHER_TASKS, WorkBoard } from './prototypes/WorkBoard'
import { CIRCUIT, EVIDENCE, TASK } from './prototypes/data'

/**
 * Prototypes, not app code: three planned tools built only from Shopfloor's
 * shared components, passing one piece of work between them.
 */
const meta: Meta = {
  title: 'Prototypes/Three tools',
  parameters: { layout: 'fullscreen' },
  tags: ['!manifest'],
  decorators: [(Story) => <div className="h-dvh"><Story /></div>]
}
export default meta
type Story = StoryObj

const nothing = (): void => {}
const task = { id: '214', name: TASK.name, doneWhen: 'The node stays connected and the wiring check passes.' }

export const PassOneItem: Story = { name: 'Pass one item between tools', render: () => <Handoff /> }

export const PacketsFailed: Story = { name: 'Packet analyzer, problem found', render: () => <PacketAnalyzer onSend={nothing} /> }
export const PacketsEmpty: Story = { name: 'Packet analyzer, empty', render: () => <PacketAnalyzer empty onSend={nothing} /> }

export const SchematicNeedsYou: Story = {
  name: 'Schematic editor, needs you',
  render: () => <SchematicEditor workingOn={TASK} stage="missing-part" onPlace={nothing} onUndo={nothing} onSend={nothing} />
}
export const SchematicChecking: Story = {
  name: 'Schematic editor, checking',
  render: () => <SchematicEditor workingOn={TASK} stage="checking" onPlace={nothing} onUndo={nothing} onSend={nothing} />
}
export const SchematicPassed: Story = {
  name: 'Schematic editor, passed',
  render: () => <SchematicEditor workingOn={TASK} stage="passed" onPlace={nothing} onUndo={nothing} onSend={nothing} />
}

export const BoardInReview: Story = {
  name: 'Work board, in review',
  render: () => (
    <WorkBoard
      tasks={[{ ...task, column: 'In review', attached: [EVIDENCE, CIRCUIT] }, ...OTHER_TASKS]}
      selectedId="214"
      onSelect={nothing}
      onSend={nothing}
      onOpenTool={nothing}
      onApprove={nothing}
    />
  )
}
export const BoardNothingSelected: Story = {
  name: 'Work board, nothing selected',
  render: () => (
    <WorkBoard tasks={OTHER_TASKS} selectedId={null} onSelect={nothing} onSend={nothing} onOpenTool={nothing} onApprove={nothing} />
  )
}

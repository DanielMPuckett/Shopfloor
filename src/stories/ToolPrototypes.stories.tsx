import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Handoff } from './prototypes/Handoff'
import { PacketAnalyzer } from './prototypes/PacketAnalyzer'
import { SchematicEditor } from './prototypes/SchematicEditor'
import { OTHER_TASKS, WorkBoard } from './prototypes/WorkBoard'
import { OtherTool } from './prototypes/OtherTool'
import { PartEditor } from './prototypes/PartEditor'
import { blankPart, BUILT_IN, useParts } from './prototypes/parts'
import { START_PIPELINE, ToolPipeline } from './prototypes/ToolPipeline'
import { CIRCUIT, EVIDENCE, TASK, TOOLS } from './prototypes/data'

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

const SOIL = { ...BUILT_IN[BUILT_IN.length - 1], id: 'soil', name: 'Soil sensor', value: 'Capacitive' }

function WithOwnPart(): React.JSX.Element {
  const parts = useParts(undefined, { mine: [SOIL], placed: [{ id: 'U4', part: SOIL, nets: { a: '3.3 V', b: 'Ground' } }] })
  return <SchematicEditor workingOn={TASK} stage="passed" onPlace={nothing} onUndo={nothing} onSend={nothing} parts={parts} />
}
export const SchematicOwnPart: Story = { name: 'Schematic editor, own part placed', render: () => <WithOwnPart /> }
function NewPartDemo(): React.JSX.Element {
  const [part, setPart] = React.useState(blankPart)
  return <PartEditor part={part} onChange={setPart} others={BUILT_IN} onSave={nothing} onCancel={nothing} />
}
export const NewPart: Story = {
  name: 'Schematic editor, new part',
  render: () => <NewPartDemo />
}

function PipelineDemo({ empty = false }: { empty?: boolean }): React.JSX.Element {
  const [value, setValue] = React.useState(empty ? { nodes: [], edges: [] } : START_PIPELINE)
  return <ToolPipeline value={value} onChange={setValue} />
}
export const PipelineOfTools: Story = { name: 'Pipeline made of tools', render: () => <PipelineDemo /> }
export const PipelineEmpty: Story = { name: 'Pipeline, empty', render: () => <PipelineDemo empty /> }

export const AnyTool: Story = {
  name: 'Any other tool, sent a task',
  render: () => {
    const tool = TOOLS.find((t) => t.id === 'circuit-simulator') ?? TOOLS[0]
    return <OtherTool tool={tool} received={TASK} attached={[EVIDENCE, CIRCUIT]} onSend={nothing} onBack={nothing} />
  }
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

import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { PipelineTabs } from '../renderer/src/components/pipeline/PipelineTabs'
import { StepTypePicker } from '../renderer/src/components/pipeline/StepTypePicker'
import { StepPanel } from '../renderer/src/components/pipeline/StepPanel'
import { insertStep, pipelineProblems, replaceStep, withGraph } from '@shared/pipeline-graph'
import type { PipelineData, PipelineStep } from '@shared/pipeline-types'

const PIPELINE_NAMES = ['default', 'hotfix', 'improvement']

const meta: Meta = {
  title: 'Pipeline/Parts',
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <div className="flex h-screen flex-col bg-bg">
        <Story />
      </div>
    )
  ]
}

export default meta
type Story = StoryObj


function TabsDemo(): React.JSX.Element {
  const [active, setActive] = useState('default')
  const [names, setNames] = useState(PIPELINE_NAMES)
  return (
    <div style={{ backgroundColor: 'var(--color-bg)', padding: '0' }}>
      <PipelineTabs
        pipelineNames={names}
        activePipeline={active}
        onSelect={setActive}
        onAdd={(n) => setNames((p) => [...p, n])}
        onRename={(o, n) => setNames((p) => p.map((x) => (x === o ? n : x)))}
        onDelete={(n) => setNames((p) => p.filter((x) => x !== n))}
      />
    </div>
  )
}

export const Tabs: Story = {
  name: 'Pipeline Tabs',
  render: () => <TabsDemo />
}

// ---------------------------------------------------------------------------
// StepTypePicker stories
// ---------------------------------------------------------------------------

function StepPickerDemo(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [last, setLast] = useState<string>('none')
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, paddingTop: 32, backgroundColor: 'var(--color-bg)' }}>
      <button
        onClick={() => setOpen(true)}
        style={{ padding: '8px 16px', background: 'var(--color-accent)', color: 'var(--color-on-accent)', borderRadius: 6, fontSize: 14 }}
      >
        Open Picker
      </button>
      <p style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>Last selected: {last}</p>
      <StepTypePicker
        open={open}
        onClose={() => setOpen(false)}
        onSelect={(s) => { setLast(s.type); setOpen(false) }}
      />
    </div>
  )
}

export const StepPicker: Story = {
  name: 'Step Type Picker',
  render: () => <StepPickerDemo />
}

// ---------------------------------------------------------------------------
// StepPanel stories
// ---------------------------------------------------------------------------

function StepPanelDemo({ step }: { step: PipelineStep }): React.JSX.Element | null {
  const [pipeline, setPipeline] = useState<PipelineData>(
    () => insertStep(withGraph({ steps: [{ type: 'run-tests', name: 'test' }] }), step).pipeline
  )
  const { nodes = [], edges = [] } = pipeline
  const node = nodes[1]
  return (
    <div className="mt-auto h-80 border-t border-border bg-bg-subtle">
      <StepPanel
        node={node}
        nodes={nodes}
        edges={edges}
        problems={pipelineProblems(pipeline, PIPELINE_NAMES).get(node.id) ?? []}
        pipelineNames={PIPELINE_NAMES}
        onChangeStep={(next) => setPipeline((p) => replaceStep(p, node.id, next))}
        onChangeNode={(next) => setPipeline((p) => withGraph({ ...p, nodes: nodes.map((n) => (n.id === next.id ? next : n)) }))}
        onRemove={() => undefined}
        onClose={() => undefined}
      />
    </div>
  )
}

export const AgentSettings: Story = {
  name: 'Step settings: agent',
  render: () => <StepPanelDemo step={{ type: 'invoke-model', name: 'implement', model: '', system_prompt: 'Write the change.' }} />
}

export const ApprovalSettings: Story = {
  name: 'Step settings: approval',
  render: () => (
    <StepPanelDemo step={{ type: 'human-gate', name: 'review', prompt: 'Check the changes.', approve_label: 'Ship it' }} />
  )
}

export const DecisionSettings: Story = {
  name: 'Step settings: grade check',
  render: () => (
    <StepPanelDemo
      step={{ type: 'if-grade-below', name: 'grade-check', dimension: 'code-quality', threshold: 'B', then_pipeline: 'improvement' }}
    />
  )
}

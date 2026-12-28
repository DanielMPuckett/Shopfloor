import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { PipelineCanvas } from '../renderer/src/components/pipeline/PipelineCanvas'
import { PipelineTabs } from '../renderer/src/components/pipeline/PipelineTabs'
import { StepTypePicker } from '../renderer/src/components/pipeline/StepTypePicker'
import { StepEditor } from '../renderer/src/components/pipeline/StepEditor'
import type { PipelineStep } from '@shared/pipeline-types'

// ---------------------------------------------------------------------------
// Sample data
// ---------------------------------------------------------------------------

const STEPS_5: PipelineStep[] = [
  { type: 'invoke-model', name: 'analyse', model: 'anthropic/claude-sonnet-5-5', system_prompt: 'Analyse the codebase.' },
  { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5' },
  { type: 'run-shell', name: 'lint', command: 'pnpm lint' },
  { type: 'run-tests', name: 'test', command: 'pnpm test' },
  { type: 'human-gate', name: 'review', prompt: 'Please review the changes before merging.' }
]

const STEP_SINGLE: PipelineStep[] = [
  { type: 'invoke-model', name: 'generate', model: 'ollama/llama3' }
]

const PIPELINE_NAMES = ['default', 'hotfix', 'improvement']

// ---------------------------------------------------------------------------
// PipelineCanvas stories
// ---------------------------------------------------------------------------

const CanvasMeta: Meta<typeof PipelineCanvas> = {
  title: 'Pipeline/Canvas',
  component: PipelineCanvas,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--color-bg)' }}>
        <Story />
      </div>
    )
  ]
}

export default CanvasMeta
type CanvasStory = StoryObj<typeof PipelineCanvas>

function StatefulCanvas({ initialSteps }: { initialSteps: PipelineStep[] }): React.JSX.Element {
  const [steps, setSteps] = useState(initialSteps)
  return (
    <PipelineCanvas
      pipelineName="default"
      steps={steps}
      pipelineNames={PIPELINE_NAMES}
      onMoveStep={(from, to) => {
        setSteps((prev) => {
          const next = [...prev]
          next.splice(to, 0, ...next.splice(from, 1))
          return next
        })
        return true
      }}
      onAddStep={(s) => setSteps((prev) => [...prev, s])}
      onUpdateStep={(i, s) => setSteps((prev) => prev.map((x, idx) => idx === i ? s : x))}
      onDeleteStep={(i) => setSteps((prev) => prev.filter((_, idx) => idx !== i))}
    />
  )
}

export const Empty: CanvasStory = {
  name: 'Empty pipeline',
  render: () => <StatefulCanvas initialSteps={[]} />
}

export const SingleStep: CanvasStory = {
  name: 'Single step',
  render: () => <StatefulCanvas initialSteps={STEP_SINGLE} />
}

export const FiveSteps: CanvasStory = {
  name: '5 steps — reorderable',
  render: () => <StatefulCanvas initialSteps={STEPS_5} />
}

export const DarkMode: CanvasStory = {
  name: '5 steps (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <StatefulCanvas initialSteps={STEPS_5} />
}

// ---------------------------------------------------------------------------
// PipelineTabs stories (separate export file would need a separate meta —
// but Storybook supports multiple named exports from the same meta, so we
// keep them here under the Canvas title and document them under sub-titles)
// ---------------------------------------------------------------------------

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

export const Tabs: CanvasStory = {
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

export const StepPicker: CanvasStory = {
  name: 'Step Type Picker',
  render: () => <StepPickerDemo />
}

// ---------------------------------------------------------------------------
// StepEditor stories
// ---------------------------------------------------------------------------

function StepEditorInvokeModelDemo(): React.JSX.Element {
  const [step, setStep] = useState<PipelineStep>({
    type: 'invoke-model',
    name: 'implement',
    model: 'anthropic/claude-sonnet-5-5',
    system_prompt: 'You are a senior engineer.'
  })
  return (
    <div style={{ display: 'flex', height: '100vh', backgroundColor: 'var(--color-bg)' }}>
      <div style={{ flex: 1 }} />
      <StepEditor step={step} index={0} pipelineNames={PIPELINE_NAMES} onChange={setStep} onClose={() => undefined} />
    </div>
  )
}

export const StepEditorInvokeModel: CanvasStory = {
  name: 'Step Editor — invoke-model',
  render: () => <StepEditorInvokeModelDemo />
}

function StepEditorHumanGateDemo(): React.JSX.Element {
  const [step, setStep] = useState<PipelineStep>({
    type: 'human-gate',
    name: 'review',
    prompt: 'Please review the generated diff.',
    approve_label: 'Ship it',
    reject_label: 'Needs work'
  })
  return (
    <div style={{ display: 'flex', height: '100vh', backgroundColor: 'var(--color-bg)' }}>
      <div style={{ flex: 1 }} />
      <StepEditor step={step} index={0} pipelineNames={PIPELINE_NAMES} onChange={setStep} onClose={() => undefined} />
    </div>
  )
}

export const StepEditorHumanGate: CanvasStory = {
  name: 'Step Editor — human-gate',
  render: () => <StepEditorHumanGateDemo />
}

function StepEditorIfGradeBelowDemo(): React.JSX.Element {
  const [step, setStep] = useState<PipelineStep>({
    type: 'if-grade-below',
    name: 'grade-check',
    dimension: 'code-quality',
    threshold: 'B',
    then_pipeline: 'improvement',
    else_pipeline: 'default'
  })
  return (
    <div style={{ display: 'flex', height: '100vh', backgroundColor: 'var(--color-bg)' }}>
      <div style={{ flex: 1 }} />
      <StepEditor step={step} index={0} pipelineNames={PIPELINE_NAMES} onChange={setStep} onClose={() => undefined} />
    </div>
  )
}

export const StepEditorIfGradeBelow: CanvasStory = {
  name: 'Step Editor — if-grade-below',
  render: () => <StepEditorIfGradeBelowDemo />
}

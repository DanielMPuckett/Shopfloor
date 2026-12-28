import type { Meta, StoryObj } from '@storybook/react-vite'
import React from 'react'
import { StepProgressBar } from '@components/StepProgressBar'
import type { PipelineStep } from '@components/StepProgressBar'

// ---------------------------------------------------------------------------
// Sample step sets
// ---------------------------------------------------------------------------

const STEP_NAMES = ['checkout', 'install-deps', 'implement', 'run-tests', 'lint']

const allPending: PipelineStep[] = STEP_NAMES.map((name) => ({ name, status: 'pending' }))

const firstRunning: PipelineStep[] = STEP_NAMES.map((name, i) => ({
  name,
  status: i === 0 ? 'running' : 'pending'
}))

const mixedStates: PipelineStep[] = [
  { name: 'checkout', status: 'done' },
  { name: 'install-deps', status: 'done' },
  { name: 'implement', status: 'running' },
  { name: 'run-tests', status: 'pending' },
  { name: 'lint', status: 'pending' }
]

const allDone: PipelineStep[] = STEP_NAMES.map((name) => ({ name, status: 'done' }))

const withFailure: PipelineStep[] = [
  { name: 'checkout', status: 'done' },
  { name: 'install-deps', status: 'done' },
  { name: 'implement', status: 'done' },
  { name: 'run-tests', status: 'failed' },
  { name: 'lint', status: 'pending' }
]

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta<typeof StepProgressBar> = {
  title: 'Tasks/StepProgressBar',
  component: StepProgressBar,
  parameters: {
    layout: 'padded'
  },
  decorators: [
    (Story) => (
      <div style={{ backgroundColor: 'var(--color-bg)', padding: '1rem', minHeight: '100vh' }}>
        <div
          style={{
            border: '1px solid var(--color-border)',
            borderRadius: '0.5rem',
            overflow: 'hidden',
            backgroundColor: 'var(--color-bg)'
          }}
        >
          <Story />
        </div>
      </div>
    )
  ]
}

export default meta
type Story = StoryObj<typeof StepProgressBar>

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

export const AllPending: Story = {
  name: 'AllPending',
  args: { steps: allPending }
}

export const AllPendingDark: Story = {
  name: 'AllPending (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: { steps: allPending }
}

export const FirstRunning: Story = {
  name: 'FirstRunning',
  args: { steps: firstRunning }
}

export const FirstRunningDark: Story = {
  name: 'FirstRunning (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: { steps: firstRunning }
}

export const MixedStates: Story = {
  name: 'MixedStates',
  args: { steps: mixedStates }
}

export const MixedStatesDark: Story = {
  name: 'MixedStates (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: { steps: mixedStates }
}

export const AllDone: Story = {
  name: 'AllDone',
  args: { steps: allDone }
}

export const AllDoneDark: Story = {
  name: 'AllDone (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: { steps: allDone }
}

export const WithFailure: Story = {
  name: 'WithFailure',
  args: { steps: withFailure }
}

export const WithFailureDark: Story = {
  name: 'WithFailure (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  args: { steps: withFailure }
}

// ---------------------------------------------------------------------------
// Extra: empty (renders nothing — component returns null for 0 steps)
// ---------------------------------------------------------------------------

export const Empty: Story = {
  name: 'Empty (no steps — renders null)',
  args: { steps: [] }
}

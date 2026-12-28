/**
 * Factory Game / Mission HUD — approved design (Variant C: Mission Dashboard)
 * Ticket: S5-04. This is the production design — no longer a prototype.
 */

import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { MemoryRouter } from 'react-router-dom'
import { MissionHUD } from '@components/MissionHUD'
import { IPC_CHANNELS } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Mock window.shopfloor for Storybook
// ---------------------------------------------------------------------------

function setupMocks(steps: Array<{
  stepName: string; stepType: string; status: string;
  inputTokens: number | null; outputTokens: number | null;
  durationMs: number | null; startedAt: number | null; completedAt: number | null;
}>): void {
  const win = window as unknown as { shopfloor?: Record<string, unknown> }
  const sf = (win.shopfloor ??= {})
  sf.runs = { ...(sf.runs as object), getActivePauses: async () => [] }
  sf.recommendations = { list: async () => [], onReady: () => () => {} }
  sf.mastery = { getChallenge: async () => null }
  sf.waves = {
    getSteps: async () => steps.map((s) => ({ id: `id-${s.stepName}`, runId: 'run-1', ...s })),
    getSummary: async () => ({
      runId: 'run-1', totalInputTokens: null, totalOutputTokens: null, steps: [], previousWave: null,
    }),
  }
}

// ---------------------------------------------------------------------------
// Decorator: wires window.electron.ipcRenderer.on as a no-op
// ---------------------------------------------------------------------------

function IpcDecorator({ children, steps }: { children: React.ReactNode; steps: Parameters<typeof setupMocks>[0] }): React.JSX.Element {
  // MissionHUD reads these in its own effect, which runs before this
  // component's effects would, so they have to be set before the first render.
  React.useState(() => {
    setupMocks(steps)
    const win = window as unknown as { electron?: unknown }
    win.electron ??= {
      ipcRenderer: { on: () => () => {}, removeAllListeners: () => {} },
    }
  })
  return <>{children}</>
}

// ---------------------------------------------------------------------------
// Mock step data for each scenario
// ---------------------------------------------------------------------------

const NOW = Date.now()

const ACTIVE_STEPS = [
  { stepName: 'Analyse codebase', stepType: 'invoke-model', status: 'complete', inputTokens: 2100, outputTokens: 640, durationMs: 4200, startedAt: NOW - 10000, completedAt: NOW - 5800 },
  { stepName: 'Implement changes', stepType: 'invoke-model', status: 'running', inputTokens: null, outputTokens: null, durationMs: null, startedAt: NOW - 5000, completedAt: null },
  { stepName: 'Run test suite', stepType: 'run-tests', status: 'queued', inputTokens: null, outputTokens: null, durationMs: null, startedAt: null, completedAt: null },
]

const COMPLETE_STEPS = [
  { stepName: 'Analyse components', stepType: 'invoke-model', status: 'complete', inputTokens: 2800, outputTokens: 890, durationMs: 3100, startedAt: NOW - 20000, completedAt: NOW - 16900 },
  { stepName: 'Apply token changes', stepType: 'run-shell', status: 'complete', inputTokens: null, outputTokens: null, durationMs: 820, startedAt: NOW - 16900, completedAt: NOW - 16080 },
  { stepName: 'Run visual tests', stepType: 'run-tests', status: 'complete', inputTokens: 4040, outputTokens: 1320, durationMs: 1540, startedAt: NOW - 16080, completedAt: NOW - 14540 },
]

const FAILED_STEPS = [
  { stepName: 'Analyse schema', stepType: 'invoke-model', status: 'complete', inputTokens: 2100, outputTokens: 580, durationMs: 2100, startedAt: NOW - 15000, completedAt: NOW - 12900 },
  { stepName: 'Apply migration', stepType: 'run-shell', status: 'failed', inputTokens: null, outputTokens: null, durationMs: 340, startedAt: NOW - 12900, completedAt: NOW - 12560 },
  { stepName: 'Verify integrity', stepType: 'run-tests', status: 'blocked', inputTokens: null, outputTokens: null, durationMs: null, startedAt: null, completedAt: null },
]

const SINGLE_STEP = [
  { stepName: 'Refactor provider layer', stepType: 'invoke-model', status: 'running', inputTokens: null, outputTokens: null, durationMs: null, startedAt: NOW - 2000, completedAt: null },
]

const NO_TOKEN_STEPS = [
  { stepName: 'Analyse codebase', stepType: 'invoke-model', status: 'complete', inputTokens: null, outputTokens: null, durationMs: 5100, startedAt: NOW - 20000, completedAt: NOW - 14900 },
  { stepName: 'Implement changes', stepType: 'invoke-model', status: 'complete', inputTokens: null, outputTokens: null, durationMs: 8200, startedAt: NOW - 14900, completedAt: NOW - 6700 },
  { stepName: 'Run tests', stepType: 'run-tests', status: 'running', inputTokens: null, outputTokens: null, durationMs: null, startedAt: NOW - 6700, completedAt: null },
]

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta<typeof MissionHUD> = {
  title: 'Factory Game/Mission HUD',
  component: MissionHUD,
  decorators: [(Story) => <MemoryRouter><Story /></MemoryRouter>],
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
}

export default meta
type Story = StoryObj<typeof MissionHUD>

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

void IPC_CHANNELS // used in IpcDecorator indirectly

function withSteps(steps: Parameters<typeof setupMocks>[0], taskTitle: string): Story {
  return {
    render: () => (
      <IpcDecorator steps={steps}>
        <div style={{ height: '100vh', display: 'flex', background: 'var(--color-bg)' }}>
          <div style={{ width: 480, borderRight: '1px solid var(--color-border)' }}>
            <MissionHUD runId="run-1" projectPath="/mock/project" projectId="proj-1" taskTitle={taskTitle} />
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-faint)', fontSize: 13 }}>
            ← Panel preview (480px)
          </div>
        </div>
      </IpcDecorator>
    ),
  }
}

export const ActiveWave: Story = withSteps(ACTIVE_STEPS, 'Wave — Implement auth middleware')
export const AllComplete: Story = withSteps(COMPLETE_STEPS, 'Wave — Theme overhaul')
export const FailedMidRun: Story = withSteps(FAILED_STEPS, 'Wave — Database migration')
export const SingleStep: Story = withSteps(SINGLE_STEP, 'Wave — Quick refactor')
export const NoTokenData: Story = withSteps(NO_TOKEN_STEPS, 'Wave — Ollama run')
export const NoRunSelected: Story = {
  render: () => (
    <IpcDecorator steps={[]}>
      <div style={{ height: '100vh', display: 'flex', background: 'var(--color-bg)' }}>
        <div style={{ width: 480, borderRight: '1px solid var(--color-border)' }}>
          <MissionHUD runId={null} projectPath="/mock/project" projectId="proj-1" />
        </div>
      </div>
    </IpcDecorator>
  ),
}

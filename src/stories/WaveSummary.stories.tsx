/**
 * Production story — Factory Game / Wave Summary
 * Ticket: S5-05 — Variant A (Full-Screen Overlay) approved by developer.
 * Variants B and C removed per standing rule: only winning design survives.
 */

import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { WaveSummary } from '../renderer/src/components/WaveSummary'
import type { WaveSummary as WaveSummaryData } from '../shared/ipc-types'

// ---------------------------------------------------------------------------
// Mock data
// ---------------------------------------------------------------------------

const BASE_STEP = {
  id: 's1', runId: 'run-1', stepType: 'invoke-model' as const,
  status: 'complete' as const, startedAt: Date.now() - 8000, completedAt: Date.now(),
}

const SUMMARIES: Record<string, WaveSummaryData> = {
  firstWave: {
    runId: 'run-1', totalInputTokens: 5300, totalOutputTokens: 1840, previousWave: null,
    steps: [
      { ...BASE_STEP, id: 's1', stepName: 'Analyse codebase', inputTokens: 2100, outputTokens: 640, durationMs: 4200 },
      { ...BASE_STEP, id: 's2', stepName: 'Implement changes', inputTokens: 3200, outputTokens: 1200, durationMs: 8100 },
      { ...BASE_STEP, id: 's3', stepType: 'run-tests', stepName: 'Run test suite', inputTokens: null, outputTokens: null, durationMs: 1540 },
    ],
  },
  improved: {
    runId: 'run-2', totalInputTokens: 2440, totalOutputTokens: 1240,
    previousWave: { totalInputTokens: 5300, totalOutputTokens: 1840 },
    steps: [
      { ...BASE_STEP, id: 's1', stepName: 'Analyse runner', inputTokens: 1900, outputTokens: 540, durationMs: 3100 },
      { ...BASE_STEP, id: 's2', stepName: 'Refactor adapter', inputTokens: 540, outputTokens: 700, durationMs: 5900 },
    ],
  },
  regressed: {
    runId: 'run-3', totalInputTokens: 8980, totalOutputTokens: 2240,
    previousWave: { totalInputTokens: 2440, totalOutputTokens: 1240 },
    steps: [
      { ...BASE_STEP, id: 's1', stepName: 'Analyse flows', inputTokens: 3400, outputTokens: 980, durationMs: 5200 },
      { ...BASE_STEP, id: 's2', stepName: 'Write tests', inputTokens: 5580, outputTokens: 1260, durationMs: 12400 },
    ],
  },
  failed: {
    runId: 'run-4', totalInputTokens: 2100, totalOutputTokens: 580,
    previousWave: { totalInputTokens: 5300, totalOutputTokens: 1840 },
    steps: [
      { ...BASE_STEP, id: 's1', stepName: 'Analyse schema', inputTokens: 2100, outputTokens: 580, durationMs: 2100 },
      { ...BASE_STEP, id: 's2', stepType: 'run-shell', status: 'failed', stepName: 'Apply migration', inputTokens: null, outputTokens: null, durationMs: 340 },
    ],
  },
}

function Wrapper({ summary, waveResult, challengeAvailable }: {
  summary: WaveSummaryData
  waveResult: 'success' | 'failed'
  challengeAvailable: boolean
}): React.JSX.Element {
  return (
    <div style={{ height: '100vh', position: 'relative', background: 'var(--color-bg)', fontFamily: 'var(--font-sans)' }}>
      {/* Fake HUD behind the overlay */}
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', gap: 1, padding: 16, opacity: 0.3, pointerEvents: 'none' }}>
        {['Analyse codebase', 'Implement changes', 'Run test suite'].map(name => (
          <div key={name} style={{ height: 56, background: 'var(--color-bg-raised)', borderRadius: 8, display: 'flex', alignItems: 'center', padding: '0 16px', borderLeft: '3px solid var(--color-success)' }}>
            <span style={{ fontSize: 13, color: 'var(--color-text)' }}>{name}</span>
          </div>
        ))}
      </div>
      <WaveSummary
        summary={summary}
        waveResult={waveResult}
        taskTitle="Implement auth middleware"
        challengeAvailable={challengeAvailable}
        onContinueToChallenge={() => { /* noop */ }}
        onSkip={() => { /* noop */ }}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Factory Game/Wave Summary',
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
}

export default meta
type Story = StoryObj

export const FirstWave: Story = { name: 'Overlay — First Wave', render: () => <Wrapper summary={SUMMARIES.firstWave} waveResult="success" challengeAvailable={true} /> }
export const Improved: Story = { name: 'Overlay — Improved (↓15%)', render: () => <Wrapper summary={SUMMARIES.improved} waveResult="success" challengeAvailable={true} /> }
export const Regressed: Story = { name: 'Overlay — Regressed (↑23%)', render: () => <Wrapper summary={SUMMARIES.regressed} waveResult="success" challengeAvailable={false} /> }
export const Failed: Story = { name: 'Overlay — Failed Wave', render: () => <Wrapper summary={SUMMARIES.failed} waveResult="failed" challengeAvailable={false} /> }
export const NoChallenge: Story = { name: 'Overlay — No Challenge Available', render: () => <Wrapper summary={SUMMARIES.firstWave} waveResult="success" challengeAvailable={false} /> }

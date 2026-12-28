/**
 * Approved design — Factory Game / Mastery Challenge
 * Ticket: S5-08 — Variant A: Full-Screen Takeover (approved 2026-12-22)
 *
 * Production implementation: src/renderer/src/components/MasteryChallenge.tsx
 * Prototype kept for visual reference only — no IPC, hardcoded mock data.
 */

import React, { useState, useCallback } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'

// ---------------------------------------------------------------------------
// Types + mock data
// ---------------------------------------------------------------------------

type ChallengeType = 'IMPLEMENT' | 'REFACTOR' | 'EXTEND'
type TestState = 'idle' | 'passed' | 'failed'
type ChallengeScenario = 'implement' | 'refactor' | 'passed' | 'failed' | 'dismissed' | 'noTest'

interface ChallengeData {
  type: ChallengeType
  title: string
  xp: number
  contextSnippet: string
  skeletonCode: string
  testResult?: { state: TestState; message?: string }
  noAcceptanceTest?: boolean
  isDismissed?: boolean
}

const SCENARIOS: Record<ChallengeScenario, ChallengeData> = {
  implement: {
    type: 'IMPLEMENT', title: 'Implement the getProvider function', xp: 100,
    contextSnippet: `// src/main/pipeline/runner.ts (lines 42–58)
//
// The runner currently hardcodes Ollama as the provider.
// Your task: implement getProvider() to look up the correct
// provider based on the step's modelId configuration.
//
// Available: providerRegistry.get(id: string): Provider | undefined
// Step config: step.config.modelId: string
// Fallback: throw if provider not found

export async function executeStep(
  step: PipelineStep,
  context: PipelineContext
): Promise<void> {
  // BEFORE: const provider = providerRegistry.get('ollama')!
  const provider = getProvider(step, context) // ← implement this
  await provider.invoke(step, context)
}`,
    skeletonCode: `function getProvider(
  step: PipelineStep,
  context: PipelineContext
): Provider {
  // TODO: implement provider lookup
  // 1. Get modelId from step.config
  // 2. Look up provider in registry
  // 3. Throw descriptive error if not found

}`,
  },
  refactor: {
    type: 'REFACTOR', title: 'Refactor the migration split logic', xp: 100,
    contextSnippet: `// src/main/db/database.ts (lines 12–45)
//
// The getDatabase() function currently uses a single MIGRATIONS
// array for both global and project databases. This was recently
// split into PROJECT_MIGRATIONS and GLOBAL_MIGRATIONS.
//
// Your task: refactor the two callers in handlers.ts to pass
// the correct flavor argument. The function signature is:
//   getDatabase(path: string, flavor: 'global' | 'project')
//
// Callers to find and fix:
//   src/main/ipc/handlers.ts:28  (global DB)
//   src/main/ipc/handlers.ts:67  (project DB)`,
    skeletonCode: `// In handlers.ts, find and update both calls:

// Global DB (line ~28):
const globalDb = getDatabase(
  /* path */,
  /* TODO: add flavor arg */
)

// Project DB (line ~67):
const projectDb = getDatabase(
  project.dbPath,
  /* TODO: add flavor arg */
)`,
  },
  passed: {
    type: 'IMPLEMENT', title: 'Implement the getProvider function', xp: 100,
    contextSnippet: `// src/main/pipeline/runner.ts (lines 42–58)
export async function executeStep(
  step: PipelineStep,
  context: PipelineContext
): Promise<void> {
  const provider = getProvider(step, context)
  await provider.invoke(step, context)
}`,
    skeletonCode: `function getProvider(
  step: PipelineStep,
  context: PipelineContext
): Provider {
  const modelId = step.config.modelId
  if (!modelId) throw new Error('Step has no modelId')
  const provider = providerRegistry.get(modelId)
  if (!provider) throw new Error(\`No provider for: \${modelId}\`)
  return provider
}`,
    testResult: { state: 'passed' },
  },
  failed: {
    type: 'IMPLEMENT', title: 'Implement the getProvider function', xp: 100,
    contextSnippet: `// src/main/pipeline/runner.ts (lines 42–58)
export async function executeStep(
  step: PipelineStep,
  context: PipelineContext
): Promise<void> {
  const provider = getProvider(step, context)
  await provider.invoke(step, context)
}`,
    skeletonCode: `function getProvider(step: PipelineStep): Provider {
  return providerRegistry.get(step.config.modelId)
}`,
    testResult: { state: 'failed', message: 'TypeError: Cannot read properties of undefined (reading \'invoke\')\n  Expected: provider to be defined\n  Got: undefined\n\n  Hint: Check that you handle the case when the provider\n  is not found in the registry.' },
  },
  dismissed: {
    type: 'EXTEND', title: 'Extend WaveStep with token telemetry', xp: 100,
    contextSnippet: `// src/main/db/database.ts
// wave_steps table was just added with columns:
//   id, run_id, step_name, status, duration_ms,
//   input_tokens, output_tokens, created_at`,
    skeletonCode: `// In wave-service.ts, persist token data after each step:
export async function recordStepComplete(
  db: Database,
  stepId: string,
  inputTokens?: number,
  outputTokens?: number
): Promise<void> {
  // TODO: upsert wave_steps row
}`,
    isDismissed: true,
  },
  noTest: {
    type: 'EXTEND', title: 'Add sidebar quest indicator', xp: 100,
    noAcceptanceTest: true,
    contextSnippet: `// src/renderer/src/components/Sidebar.tsx
// The sidebar shows project name but no quest state.
// Add a compact indicator below the project name that
// shows the active quest title and progress.
//
// Quest data will come from: useActiveQuest(projectId)
// (IPC hook, implemented in a parallel ticket)`,
    skeletonCode: `// In Sidebar.tsx, below the project name div:
{activeQuest && (
  <div className="...">
    {/* TODO: render quest indicator here */}
    {/* Use the approved Storybook design */}
  </div>
)}`,
  },
}

function TypeBadge({ type }: { type: ChallengeType }) {
  const colors: Record<ChallengeType, string> = {
    IMPLEMENT: 'var(--color-accent)',
    REFACTOR: 'var(--color-warning)',
    EXTEND: 'var(--color-success)',
  }
  return (
    <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', padding: '2px 8px', borderRadius: 999, background: colors[type] + '20', color: colors[type] }}>
      {type}
    </span>
  )
}

function XPBadge({ xp }: { xp: number }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 999, background: 'rgba(99,102,241,0.15)', color: 'var(--color-accent)' }}>
      +{xp} XP
    </span>
  )
}

function XPGainAnimation() {
  return (
    <div style={{ position: 'absolute', top: '40%', left: '50%', transform: 'translateX(-50%)', zIndex: 200, pointerEvents: 'none' }}>
      <style>{`@keyframes xp-float { 0%{opacity:1;transform:translateY(0) translateX(-50%)} 100%{opacity:0;transform:translateY(-60px) translateX(-50%)} }`}</style>
      <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--color-accent)', animation: 'xp-float 1.5s ease-out forwards', whiteSpace: 'nowrap' }}>
        +100 XP ⚡
      </div>
    </div>
  )
}

function CodeBlock({ code, highlighted }: { code: string; highlighted?: boolean }) {
  return (
    <pre style={{
      margin: 0, padding: '12px 16px',
      background: highlighted ? 'rgba(99,102,241,0.08)' : '#0d1117',
      borderRadius: 8, overflowX: 'auto', fontSize: 12, lineHeight: 1.6,
      color: '#c9d1d9', fontFamily: 'var(--font-mono)',
      border: '1px solid var(--color-border)',
      flex: 1,
    }}>
      {code}
    </pre>
  )
}

function TestResultPanel({ result, noTest }: { result?: ChallengeData['testResult']; noTest?: boolean }) {
  if (noTest) return (
    <div style={{ padding: '10px 14px', background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.2)', borderRadius: 8, fontSize: 12, color: 'var(--color-text-muted)' }}>
      No automated test — submit when confident.
    </div>
  )
  if (!result || result.state === 'idle') return (
    <div style={{ padding: '10px 14px', background: 'var(--color-bg)', border: '1px solid var(--color-border)', borderRadius: 8, fontSize: 12, color: 'var(--color-text-faint)' }}>
      Run tests to see results.
    </div>
  )
  if (result.state === 'passed') return (
    <div style={{ padding: '10px 14px', background: 'rgba(22,163,74,0.1)', border: '1px solid rgba(22,163,74,0.3)', borderRadius: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-success)', marginBottom: 2 }}>✓ All tests passed</div>
      <div style={{ fontSize: 11, color: 'var(--color-text-muted)' }}>Implementation looks correct.</div>
    </div>
  )
  return (
    <div style={{ padding: '10px 14px', background: 'rgba(220,38,38,0.08)', border: '1px solid rgba(220,38,38,0.2)', borderRadius: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-error)', marginBottom: 6 }}>✗ Tests failed</div>
      <pre style={{ margin: 0, fontSize: 11, color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)', whiteSpace: 'pre-wrap' }}>{result.message}</pre>
    </div>
  )
}

function ActionBar({ data, canComplete, onComplete, compact }: { data: ChallengeData; canComplete: boolean; onComplete: () => void; compact?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <button style={{ fontSize: 12, padding: compact ? '6px 12px' : '8px 16px', borderRadius: 6, border: 'none', background: 'transparent', color: 'var(--color-text-faint)', cursor: 'pointer' }}>
        Dismiss
      </button>
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={{ fontSize: 12, padding: compact ? '6px 12px' : '8px 16px', borderRadius: 6, border: '1px solid var(--color-border)', background: 'var(--color-bg-raised)', color: 'var(--color-text)', cursor: 'pointer', fontWeight: 600 }}>
          Run Tests
        </button>
        <button onClick={onComplete} disabled={!canComplete} style={{
          fontSize: 12, padding: compact ? '6px 12px' : '8px 16px', borderRadius: 6, border: 'none',
          background: canComplete ? 'var(--color-accent)' : 'var(--color-bg-raised)',
          color: canComplete ? '#fff' : 'var(--color-text-faint)',
          cursor: canComplete ? 'pointer' : 'not-allowed',
          fontWeight: 700, transition: 'all 0.15s',
        }}>
          Complete +{data.xp} XP
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Variant A — Full-screen takeover
// ---------------------------------------------------------------------------

function VariantAFullScreen({ data, onComplete, showXP }: { data: ChallengeData; onComplete: () => void; showXP: boolean }) {
  const canComplete = !!(data.testResult?.state === 'passed' || data.noAcceptanceTest)
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'var(--color-bg)', display: 'flex', flexDirection: 'column', zIndex: 100, opacity: data.isDismissed ? 0.3 : 1, transition: 'opacity 0.3s' }}>
      {showXP && <XPGainAnimation />}
      {/* Top bar */}
      <div style={{ padding: '12px 20px', borderBottom: '1px solid var(--color-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <TypeBadge type={data.type} />
          <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--color-text)' }}>{data.title}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <XPBadge xp={data.xp} />
          <button style={{ background: 'none', border: 'none', color: 'var(--color-text-faint)', cursor: 'pointer', fontSize: 12 }}>✕ Dismiss</button>
        </div>
      </div>
      {/* Two-column layout */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        {/* Left: context */}
        <div style={{ flex: 1, borderRight: '1px solid var(--color-border)', padding: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-faint)' }}>CONTEXT</div>
          <CodeBlock code={data.contextSnippet} />
        </div>
        {/* Right: editor + results */}
        <div style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: 'var(--color-text-faint)' }}>YOUR IMPLEMENTATION</div>
          <CodeBlock code={data.skeletonCode} highlighted />
          <TestResultPanel result={data.testResult} noTest={data.noAcceptanceTest} />
        </div>
      </div>
      {/* Bottom action bar */}
      <div style={{ padding: '12px 20px', borderTop: '1px solid var(--color-border)', background: 'var(--color-bg-raised)' }}>
        <ActionBar data={data} canComplete={canComplete} onComplete={onComplete} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Wrapper (Variant A only — approved design)
// ---------------------------------------------------------------------------

function MasteryChallengePrototype({ scenarioKey }: { scenarioKey: ChallengeScenario }) {
  const [showXP, setShowXP] = useState(false)
  const data = SCENARIOS[scenarioKey]
  const handleComplete = useCallback(() => { setShowXP(true); setTimeout(() => setShowXP(false), 1600) }, [])

  return (
    <div style={{ height: '100vh', position: 'relative', background: 'var(--color-bg)', fontFamily: 'var(--font-sans)' }}>
      <VariantAFullScreen data={data} onComplete={handleComplete} showXP={showXP} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  // Drawn by hand before the component existed, so Claude must not copy it
  tags: ['!manifest'],
  title: 'Factory Game/Mastery Challenge',
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
}

export default meta
type Story = StoryObj

export const Implement: Story = { name: 'Implement Challenge', render: () => <MasteryChallengePrototype scenarioKey="implement" /> }
export const Refactor: Story = { name: 'Refactor Challenge', render: () => <MasteryChallengePrototype scenarioKey="refactor" /> }
export const Passed: Story = { name: 'Tests Passed', render: () => <MasteryChallengePrototype scenarioKey="passed" /> }
export const Failed: Story = { name: 'Tests Failed', render: () => <MasteryChallengePrototype scenarioKey="failed" /> }
export const Dismissed: Story = { name: 'Dismissed State', render: () => <MasteryChallengePrototype scenarioKey="dismissed" /> }
export const NoTest: Story = { name: 'No Acceptance Test', render: () => <MasteryChallengePrototype scenarioKey="noTest" /> }

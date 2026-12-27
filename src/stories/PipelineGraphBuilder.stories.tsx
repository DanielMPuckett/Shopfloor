/**
 * Production graph builder (ticket M1-09, Phase E). Unlike
 * GraphBuilder.stories.tsx (the throwaway UX exploration this was built
 * from), the components exercised here are the real production ones:
 * src/renderer/src/components/pipeline/graph/{GraphCanvas,EntryPointPanel}.tsx,
 * wired against the real graph model (src/shared/pipeline-types.ts,
 * pipeline-graph.ts) and the real `rules:override` IPC flow (mocked below,
 * the same way MissionHUD.stories.tsx mocks window.shopfloor/window.electron).
 */
import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react'
import { GraphCanvas } from '../renderer/src/components/pipeline/graph/GraphCanvas'
import { EntryPointPanel } from '../renderer/src/components/pipeline/graph/EntryPointPanel'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { GraphNode, Edge, EntryPoint, Port } from '@shared/pipeline-types'

// ---------------------------------------------------------------------------
// window.shopfloor / window.electron mocks (same convention as
// MissionHUD.stories.tsx) — GraphCanvas calls window.shopfloor.rules.override
// and subscribes to RUN_* events via window.electron.ipcRenderer.
// ---------------------------------------------------------------------------

type IpcHandler = (event: unknown, payload: unknown) => void

function installIpcMock(): { fire: (channel: string, payload: unknown) => void } {
  const handlers = new Map<string, Set<IpcHandler>>()
  ;(window as unknown as Record<string, unknown>).electron = {
    ipcRenderer: {
      on: (channel: string, handler: IpcHandler) => {
        if (!handlers.has(channel)) handlers.set(channel, new Set())
        handlers.get(channel)?.add(handler)
      },
      removeListener: (channel: string, handler: IpcHandler) => {
        handlers.get(channel)?.delete(handler)
      },
      removeAllListeners: (channel: string) => {
        handlers.delete(channel)
      }
    }
  }
  return {
    fire: (channel: string, payload: unknown) => {
      for (const h of handlers.get(channel) ?? []) h(null, payload)
    }
  }
}

/** Resolves true only when `reason` is non-empty — mirrors runner.ts's resolveGate server-side check. */
function installRulesOverrideMock(onOverride?: (runId: string, stepName: string, reason: string) => void): void {
  if (!window.shopfloor) (window as unknown as Record<string, unknown>).shopfloor = {}
  const sf = window.shopfloor as unknown as Record<string, unknown>
  sf.rules = {
    override: async (runId: string, stepName: string, reason: string): Promise<boolean> => {
      if (reason.trim() === '') return false
      onOverride?.(runId, stepName, reason)
      return true
    }
  }
}

// ---------------------------------------------------------------------------
// Sample graph data
// ---------------------------------------------------------------------------

function port(id: string, type: string, overrides: Partial<Port> = {}): Port {
  return { id, type, minItems: 1, maxItems: null, allowsMixedTypes: false, ...overrides }
}

const LINEAR_NODES: GraphNode[] = [
  {
    id: 'n-analyse',
    name: 'Analyse',
    step: { type: 'invoke-model', name: 'analyse', model: 'anthropic/claude-sonnet-5-5' },
    inputPorts: [],
    outputPorts: [port('out', 'text', { minItems: 0 })],
    rules: []
  },
  {
    id: 'n-implement',
    name: 'Implement',
    step: { type: 'invoke-model', name: 'implement', model: 'anthropic/claude-sonnet-5-5' },
    inputPorts: [port('in', 'text')],
    outputPorts: [port('out', 'agent-output')],
    rules: []
  },
  {
    id: 'n-test',
    name: 'Test',
    step: { type: 'run-tests', name: 'test', command: 'pnpm test' },
    inputPorts: [port('in', 'agent-output')],
    outputPorts: [port('out', 'agent-output')],
    rules: []
  },
  {
    id: 'n-review',
    name: 'Review',
    step: { type: 'human-gate', name: 'review', prompt: 'Please review.' },
    inputPorts: [port('in', 'agent-output')],
    outputPorts: [],
    rules: []
  }
]

const LINEAR_EDGES: Edge[] = [
  { id: 'e0', sourceNodeId: 'n-analyse', sourcePortId: 'out', targetNodeId: 'n-implement', targetPortId: 'in' },
  { id: 'e1', sourceNodeId: 'n-implement', sourcePortId: 'out', targetNodeId: 'n-test', targetPortId: 'in' },
  { id: 'e2', sourceNodeId: 'n-test', sourcePortId: 'out', targetNodeId: 'n-review', targetPortId: 'in' }
]

const JOIN_NODES: GraphNode[] = [
  {
    id: 'n-plan',
    name: 'Plan',
    step: { type: 'custom', name: 'plan', exec: './plan.sh' },
    inputPorts: [],
    outputPorts: [port('out', 'text', { minItems: 0, maxItems: null })],
    rules: []
  },
  {
    id: 'n-backend',
    name: 'Build backend',
    step: { type: 'invoke-model', name: 'build-backend', model: 'anthropic/claude-sonnet-5-5' },
    inputPorts: [port('in', 'text')],
    outputPorts: [port('out', 'agent-output')],
    rules: []
  },
  {
    id: 'n-frontend',
    name: 'Build frontend',
    step: { type: 'invoke-model', name: 'build-frontend', model: 'anthropic/claude-sonnet-5-5' },
    inputPorts: [port('in', 'text')],
    outputPorts: [port('out', 'agent-output')],
    rules: []
  },
  {
    id: 'n-join',
    name: 'Join',
    step: { type: 'custom', name: 'join', exec: './join.sh' },
    inputPorts: [port('i0', 'agent-output'), port('i1', 'agent-output')],
    outputPorts: [port('out', 'agent-output')],
    rules: []
  }
]

const JOIN_EDGES: Edge[] = [
  { id: 'e0', sourceNodeId: 'n-plan', sourcePortId: 'out', targetNodeId: 'n-backend', targetPortId: 'in' },
  { id: 'e1', sourceNodeId: 'n-plan', sourcePortId: 'out', targetNodeId: 'n-frontend', targetPortId: 'in' },
  { id: 'e2', sourceNodeId: 'n-backend', sourcePortId: 'out', targetNodeId: 'n-join', targetPortId: 'i0' },
  { id: 'e3', sourceNodeId: 'n-frontend', sourcePortId: 'out', targetNodeId: 'n-join', targetPortId: 'i1' }
]

const RULE_TIER_NODES: GraphNode[] = [
  {
    id: 'n-open-pr',
    name: 'Open PR',
    step: { type: 'custom', name: 'open-pr', exec: 'gh pr create' },
    inputPorts: [port('in', 'agent-output')],
    outputPorts: [port('out', 'pr')],
    rules: [
      { id: 'r-locked', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'e-fallback' },
      { id: 'r-overridable', kind: 'fallback', tier: 'overridable', governanceScope: 'both', fallbackEdgeId: 'e-fallback' },
      { id: 'r-recommended', kind: 'judgment-call', tier: 'recommended', governanceScope: 'both' }
    ]
  }
]

const INCOMPATIBLE_NODES: GraphNode[] = [
  {
    id: 'n-left',
    name: 'Run tests',
    step: { type: 'run-tests', name: 'run-tests' },
    inputPorts: [],
    outputPorts: [port('out', 'text', { minItems: 0 })],
    rules: []
  },
  {
    id: 'n-right',
    name: 'Review PR',
    step: { type: 'human-gate', name: 'review-pr' },
    inputPorts: [port('in', 'pr')],
    outputPorts: [],
    rules: []
  }
]

// ---------------------------------------------------------------------------
// GraphCanvas stories
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Pipeline/Graph Builder (production)',
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } }
}
export default meta
type Story = StoryObj

function StatefulGraph({ initialNodes, initialEdges }: { initialNodes: GraphNode[]; initialEdges: Edge[] }): React.JSX.Element {
  const [nodes, setNodes] = useState(initialNodes)
  const [edges, setEdges] = useState(initialEdges)
  React.useEffect(() => {
    installIpcMock()
    installRulesOverrideMock()
  }, [])
  return (
    <div style={{ height: '100vh' }}>
      <GraphCanvas
        nodes={nodes}
        edges={edges}
        onChangeGraph={(n, e) => {
          setNodes(n)
          setEdges(e)
        }}
      />
    </div>
  )
}

export const Empty: Story = {
  name: '1. Empty canvas',
  render: () => <StatefulGraph initialNodes={[]} initialEdges={[]} />
}

export const LinearPipeline: Story = {
  name: '2. Linear pipeline (4 nodes)',
  render: () => <StatefulGraph initialNodes={LINEAR_NODES} initialEdges={LINEAR_EDGES} />
}

export const ParallelBranchJoin: Story = {
  name: '3. Parallel branch + join (auto-detected from 2 input ports)',
  render: () => <StatefulGraph initialNodes={JOIN_NODES} initialEdges={JOIN_EDGES} />
}

export const RuleTiers: Story = {
  name: '4. Rule tiers on a node (locked / overridable / recommended)',
  render: () => <StatefulGraph initialNodes={RULE_TIER_NODES} initialEdges={[]} />
}

export const IncompatibleEdgeRefused: Story = {
  name: '5. Incompatible edge — click "text" output then "pr" input to see the refusal',
  render: () => <StatefulGraph initialNodes={INCOMPATIBLE_NODES} initialEdges={[]} />
}

// ---------------------------------------------------------------------------
// Override-reason prompt, wired to a mocked rules:override IPC call and a
// simulated pending 'rule-override' stop gate (AC3) — empty submit is
// blocked client-side regardless of the mock; a valid submit calls through.
// ---------------------------------------------------------------------------

function OverridePromptDemo(): React.JSX.Element {
  const [nodes] = useState(RULE_TIER_NODES)
  const [overrideLog, setOverrideLog] = useState<string[]>([])

  React.useEffect(() => {
    const { fire } = installIpcMock()
    installRulesOverrideMock((runId, stepName, reason) => {
      setOverrideLog((prev) => [...prev, `${runId}/${stepName}: "${reason}"`])
    })
    // Simulate the run pausing on the overridable rule, same payload shape
    // runner.ts's pauseForStopGate sends for a 'rule-override' gate.
    const timer = setTimeout(() => {
      fire(IPC_CHANNELS.RUN_GATE_PENDING, {
        runId: 'run-1',
        stepName: 'open-pr',
        kind: 'rule-override',
        nodeId: 'n-open-pr',
        ruleId: 'r-overridable'
      })
    }, 0)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ color: '#9eabaf', fontFamily: 'sans-serif', fontSize: 12, padding: 8 }}>
        A run is simulated as paused on the overridable rule. Click its "Override" button: submitting empty is
        blocked with an inline error; submitting text calls through to the mocked rules:override IPC and records
        below.
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <GraphCanvas nodes={nodes} edges={[]} onChangeGraph={() => undefined} />
      </div>
      {overrideLog.length > 0 && (
        <div style={{ color: '#4fb3a9', fontFamily: 'monospace', fontSize: 11, padding: 8 }}>
          Recorded via rules:override: {overrideLog[overrideLog.length - 1]}
        </div>
      )}
    </div>
  )
}

export const OverrideReasonPrompt: Story = {
  name: '6. Override-reason prompt (empty reason blocked, valid submit wired to rules:override)',
  render: () => <OverridePromptDemo />
}

// ---------------------------------------------------------------------------
// EntryPointPanel stories (AC4)
// ---------------------------------------------------------------------------

function StatefulEntryPoints({ initial }: { initial: EntryPoint[] }): React.JSX.Element {
  const [entryPoints, setEntryPoints] = useState(initial)
  return (
    <div style={{ height: '100vh', background: '#1e2427' }}>
      <EntryPointPanel entryPoints={entryPoints} nodes={LINEAR_NODES} onChange={setEntryPoints} />
    </div>
  )
}

export const EntryPointsEmpty: StoryObj<typeof EntryPointPanel> = {
  name: '7a. Entry points — empty',
  render: () => <StatefulEntryPoints initial={[]} />
}

export const EntryPointsPopulated: StoryObj<typeof EntryPointPanel> = {
  name: '7b. Entry points — populated (add/edit/remove)',
  render: () => (
    <StatefulEntryPoints
      initial={[
        { id: '1', kind: 'manual', targetNodeId: 'n-analyse' },
        { id: '2', kind: 'event', targetNodeId: 'n-implement', defaultInputItems: [{ type: 'any', value: 'issue url' }] },
        { id: '3', kind: 'schedule', targetNodeId: 'n-test' },
        {
          id: '4',
          kind: 'pipeline',
          targetNodeId: 'n-review',
          defaultInputItems: [
            { type: 'any', value: 'diff' },
            { type: 'any', value: 'test result' }
          ]
        }
      ]}
    />
  )
}

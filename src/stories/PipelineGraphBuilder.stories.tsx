/**
 * Production graph builder (ticket M1-09, Phase E). Unlike
 * GraphBuilder.stories.tsx (the throwaway UX exploration this was built
 * from), the components exercised here are the real production ones:
 * src/renderer/src/components/pipeline/graph/{GraphCanvas,EntryPointPanel}.tsx,
 * wired against the real graph model (src/shared/pipeline-types.ts,
 * pipeline-graph.ts).
 */
import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { GraphCanvas } from '../renderer/src/components/pipeline/graph/GraphCanvas'
import { EntryPointPanel } from '../renderer/src/components/pipeline/graph/EntryPointPanel'
import type { AutomaticStart } from '@shared/ipc-types'
import type { GraphNode, Edge, EntryPoint, Port } from '@shared/pipeline-types'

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

export const FollowingARun: Story = {
  name: '6. Following a run',
  render: () => (
    <div style={{ height: '100vh' }}>
      <GraphCanvas
        nodes={LINEAR_NODES}
        edges={LINEAR_EDGES}
        onChangeGraph={() => undefined}
        runStates={
          new Map([
            [LINEAR_NODES[0].step.name, { state: 'done' as const, label: 'Done by you' }],
            [LINEAR_NODES[1].step.name, { state: 'running' as const }],
            [LINEAR_NODES[2].step.name, { state: 'needs-you' as const }]
          ])
        }
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// EntryPointPanel stories (AC4)
// ---------------------------------------------------------------------------

function startOf(entryPointId: string, missedCount: number): AutomaticStart {
  return {
    pipelineName: 'default',
    entryPointId,
    missedAt: missedCount > 0 ? Date.now() - 3_600_000 : null,
    missedCount,
    problem: null
  }
}

function StatefulEntryPoints({ initial }: { initial: EntryPoint[] }): React.JSX.Element {
  const [entryPoints, setEntryPoints] = useState(initial)
  // The first schedule is on, and missed two starts.
  const [starts, setStarts] = useState(
    () => new Map(initial.filter((e) => e.kind === 'schedule').map((e) => [e.id, startOf(e.id, 2)]))
  )
  function setStart(id: string, start: AutomaticStart | null): void {
    setStarts((prev) => {
      const next = new Map(prev)
      if (start == null) next.delete(id)
      else next.set(id, start)
      return next
    })
  }
  return (
    <div style={{ height: '100vh', background: '#1e2427' }}>
      <EntryPointPanel
        entryPoints={entryPoints}
        nodes={LINEAR_NODES}
        otherPipelines={['build', 'release']}
        starts={starts}
        onChange={setEntryPoints}
        onSetOn={(id, on) => setStart(id, on ? startOf(id, 0) : null)}
        onAnswer={(id) => setStart(id, startOf(id, 0))}
      />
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
        { id: '2', kind: 'event', event: 'run', pipeline: 'build', targetNodeId: 'n-implement', defaultInputItems: [{ type: 'any', value: 'issue url' }] },
        { id: '3', kind: 'schedule', targetNodeId: 'n-test', schedule: '0 9 * * 1-5', timeZone: 'Europe/Paris' },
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

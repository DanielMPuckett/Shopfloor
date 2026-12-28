/**
 * THROWAWAY DESIGN — not for production (ticket M1-09, Phase E)
 *
 * What this shows: exploration of the graph-based pipeline builder —
 * nodes with typed multi-item ports, edges, per-node rules with tiers,
 * a parallel branch/join, the override-reason prompt, entry-point
 * management, and the live run-state overlay. None of the components
 * below are real production code: they are inline, hardcoded, single-file
 * mockups built only so the Backend Engineer has something concrete to
 * look at and implement against. See
 * .context/implementations/ux-designer-phase-e.md for the rationale
 * behind each decision and exact interaction notes per acceptance
 * criterion.
 *
 * Key decisions (full rationale in the implementation doc):
 * - Node shapes reuse the prototype's one-shape-per-step-kind convention
 *   (circle/square/diamond/hexagon) via CSS clip-path, not real SVG path
 *   data — faster to write, same visual read.
 * - Colours are the literal docs/DESIGN.md token values, hardcoded,
 *   NOT the app's current --color-accent/--color-* CSS vars. Those vars
 *   still carry the old purple-accent/card look docs/DESIGN.md explicitly
 *   rejects and haven't been migrated yet — reusing them here would
 *   reinforce the wrong look.
 * - Ports are distinguished by shape (diamond = input, circle = output)
 *   AND a short type abbreviation printed inside the port, not by colour
 *   alone — colour is a third, redundant cue.
 * - Rule tiers are distinguished by icon + border style (locked/dashed/
 *   dotted), not colour alone, for the same reason.
 * - The override-reason prompt is an inline panel under the rule, not a
 *   modal/card — docs/DESIGN.md: "No cards or boxed containers. Lines
 *   divide regions."
 * - Entry-point management is a plain list with inline edit rows, not a
 *   table/card grid, for the same reason.
 *
 * Open questions for the Backend Engineer: see the implementation doc's
 * "Open questions" section.
 */
import React, { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Lock, Unlock, Flag, User, GitBranch, Zap, Clock, X, Plus, Check, type LucideIcon } from 'lucide-react'

// ---------------------------------------------------------------------------
// docs/DESIGN.md tokens, hardcoded (see file header for why these aren't the
// app's current CSS vars)
// ---------------------------------------------------------------------------

const T = {
  ground: '#2b3235',
  floor: '#1e2427',
  side: '#252b2e',
  line: '#414b4f',
  ink: '#e9ece7',
  muted: '#9eabaf',
  waiting: '#6f7c81',
  running: '#5aa9e6',
  done: '#4fb3a9',
  needsYou: '#f2b705',
  failed: '#e4572e',
  font: '"Barlow Semi Condensed", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace'
}

// A small, deliberately-not-color-theorized palette for port *types* — kept
// visually distinct from the run-state palette above so a port's type is
// never mistaken for a node's run state. See port glyph notes below.
const PORT_TYPE: Record<string, { label: string; color: string }> = {
  text: { label: 'Tx', color: '#5aa9e6' },
  image: { label: 'Im', color: '#4fb3a9' },
  pr: { label: 'PR', color: '#f2b705' },
  'agent-output': { label: 'Ao', color: '#9b8cf2' },
  any: { label: '•', color: '#9eabaf' }
}

function portMeta(type: string): { label: string; color: string } {
  return PORT_TYPE[type] ?? { label: type.slice(0, 2), color: T.muted }
}

// ---------------------------------------------------------------------------
// Node shapes — one shape per step kind, reusing the existing
// prototype/v2 convention (agent circle, command square, decision diamond,
// human hexagon). CSS clip-path stands in for the prototype's hand-drawn
// SVG paths; same visual read, far less code for a throwaway.
// ---------------------------------------------------------------------------

type NodeKind = 'agent' | 'command' | 'decision' | 'human' | 'join'
type RunState = 'waiting' | 'running' | 'done' | 'needs-you' | 'failed' | null

const SHAPE_STYLE: Record<NodeKind, React.CSSProperties> = {
  agent: { borderRadius: '50%' },
  command: { borderRadius: 4 },
  decision: { clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)', borderRadius: 0 },
  human: { clipPath: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)', borderRadius: 0 },
  join: { borderRadius: 4 }
}

const STATE_COLOR: Record<Exclude<RunState, null>, string> = {
  waiting: T.waiting,
  running: T.running,
  done: T.done,
  'needs-you': T.needsYou,
  failed: T.failed
}

interface PortSpec {
  id: string
  type: string
  many?: boolean
}

interface RuleSpec {
  id: string
  text: string
  tier: 'locked' | 'overridable' | 'recommended'
}

interface NodeSpec {
  id: string
  x: number
  y: number
  kind: NodeKind
  name: string
  sub?: string
  inPorts?: PortSpec[]
  outPorts?: PortSpec[]
  rules?: RuleSpec[]
  state?: RunState
  size?: number
}

function RuleBadge({ rule, onOverrideClick }: { rule: RuleSpec; onOverrideClick?: () => void }): React.JSX.Element {
  const style: React.CSSProperties =
    rule.tier === 'locked'
      ? { border: `2px solid ${T.ink}`, background: T.side }
      : rule.tier === 'overridable'
        ? { border: `1px dashed ${T.muted}`, background: 'transparent' }
        : { border: `1px dotted ${T.muted}`, background: 'transparent', opacity: 0.85 }
  const Icon = rule.tier === 'locked' ? Lock : rule.tier === 'overridable' ? Unlock : Flag
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '2px 8px',
        borderRadius: 3,
        fontSize: 12,
        color: T.ink,
        fontFamily: T.font,
        ...style
      }}
    >
      <Icon size={12} />
      <span>{rule.text}</span>
      {rule.tier === 'overridable' && onOverrideClick && (
        <button
          onClick={onOverrideClick}
          style={{
            marginLeft: 4,
            fontSize: 11,
            background: 'transparent',
            border: `1px solid ${T.muted}`,
            borderRadius: 3,
            color: T.muted,
            cursor: 'pointer',
            padding: '1px 6px'
          }}
        >
          Override
        </button>
      )}
    </div>
  )
}

function Port({
  side,
  index,
  total,
  port,
  size,
  onClick,
  highlighted
}: {
  side: 'in' | 'out'
  index: number
  total: number
  port: PortSpec
  size: number
  onClick?: () => void
  highlighted?: boolean
}): React.JSX.Element {
  const meta = portMeta(port.type)
  const spacing = size / (total + 1)
  const top = spacing * (index + 1) - 7
  // Input ports are diamonds, output ports are circles — a second,
  // non-colour cue for port direction (type is read from the abbreviation).
  const shape: React.CSSProperties =
    side === 'in'
      ? { transform: 'translate(-50%, -50%) rotate(45deg)', borderRadius: 2 }
      : { transform: 'translate(-50%, -50%)', borderRadius: '50%' }
  return (
    <button
      onClick={onClick}
      title={`${port.type}${port.many ? ' (many)' : ''}`}
      aria-label={`${side === 'in' ? 'Input' : 'Output'} port: ${port.type}${port.many ? ', many' : ''}`}
      style={{
        position: 'absolute',
        left: side === 'in' ? 0 : size,
        top,
        width: 15,
        height: 15,
        border: `2px solid ${highlighted ? T.ink : meta.color}`,
        background: T.floor,
        color: meta.color,
        fontSize: 7,
        fontWeight: 700,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: onClick ? 'crosshair' : 'default',
        fontFamily: T.mono,
        boxShadow: highlighted ? `0 0 0 3px ${T.ink}44` : undefined,
        ...shape
      }}
    >
      <span style={{ transform: side === 'in' ? 'rotate(-45deg)' : undefined }}>{meta.label}</span>
    </button>
  )
}

function Node({
  node,
  selected,
  onSelect,
  onPortClick,
  highlightPortId
}: {
  node: NodeSpec
  selected?: boolean
  onSelect?: () => void
  onPortClick?: (side: 'in' | 'out', portId: string) => void
  highlightPortId?: string
}): React.JSX.Element {
  const size = node.size ?? 84
  const stateColor = node.state ? STATE_COLOR[node.state] : T.waiting
  return (
    <div
      style={{ position: 'absolute', left: node.x, top: node.y, width: size }}
      onClick={onSelect}
    >
      <div
        style={{
          position: 'relative',
          width: size,
          height: size,
          background: T.ground,
          border: `2px solid ${selected ? T.ink : T.line}`,
          boxShadow: selected ? `0 0 0 3px ${T.running}33` : '0 3px 0 0 ' + T.side,
          cursor: onSelect ? 'pointer' : 'default',
          ...SHAPE_STYLE[node.kind]
        }}
      >
        {/* run-state lamp — reuses docs/DESIGN.md's state-colour convention
            (waiting/running/done/needs-you/failed), not a new one */}
        {node.state && (
          <div
            title={`State: ${node.state}`}
            style={{
              position: 'absolute',
              top: -6,
              right: -6,
              width: 14,
              height: 14,
              borderRadius: '50%',
              background: stateColor,
              border: `2px solid ${T.floor}`,
              animation: node.state === 'running' ? 'none' : undefined
            }}
          />
        )}
        {(node.inPorts ?? []).map((p, i) => (
          <Port
            key={p.id}
            side="in"
            index={i}
            total={(node.inPorts ?? []).length}
            port={p}
            size={size}
            onClick={onPortClick ? () => onPortClick('in', p.id) : undefined}
            highlighted={highlightPortId === p.id}
          />
        ))}
        {(node.outPorts ?? []).map((p, i) => (
          <Port
            key={p.id}
            side="out"
            index={i}
            total={(node.outPorts ?? []).length}
            port={p}
            size={size}
            onClick={onPortClick ? () => onPortClick('out', p.id) : undefined}
            highlighted={highlightPortId === p.id}
          />
        ))}
      </div>
      <div style={{ textAlign: 'center', marginTop: 8, fontFamily: T.font, color: T.ink, fontSize: 14 }}>
        {node.name}
      </div>
      {node.sub && (
        <div style={{ textAlign: 'center', fontFamily: T.font, color: T.muted, fontSize: 11 }}>{node.sub}</div>
      )}
      {node.rules && node.rules.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 6, alignItems: 'center' }}>
          {node.rules.map((r) => (
            <RuleBadge key={r.id} rule={r} />
          ))}
        </div>
      )}
    </div>
  )
}

function Edge({ from, to }: { from: { x: number; y: number }; to: { x: number; y: number } }): React.JSX.Element {
  const mx = (from.x + to.x) / 2
  const d = `M${from.x} ${from.y} C${mx} ${from.y} ${mx} ${to.y} ${to.x} ${to.y}`
  return (
    <>
      {/* rail under the connector, per docs/DESIGN.md */}
      <path d={d} fill="none" stroke={T.line} strokeWidth={6} opacity={0.4} />
      <path d={d} fill="none" stroke={T.muted} strokeWidth={2} />
    </>
  )
}

function Canvas({
  width,
  height,
  children,
  edges
}: {
  width: number
  height: number
  children: React.ReactNode
  edges?: Array<{ from: { x: number; y: number }; to: { x: number; y: number } }>
}): React.JSX.Element {
  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        background: `${T.floor} radial-gradient(${T.line} 1px, transparent 1px)`,
        backgroundSize: '22px 22px',
        border: `1px solid ${T.line}`,
        overflow: 'hidden'
      }}
    >
      <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
        {edges?.map((e, i) => <Edge key={i} from={e.from} to={e.to} />)}
      </svg>
      {children}
    </div>
  )
}

function Frame({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div style={{ background: T.floor, padding: 24, minHeight: '100vh', fontFamily: T.font }}>{children}</div>
  )
}

// ---------------------------------------------------------------------------
// Story: empty canvas
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Pipeline/Graph Builder (M1-09 exploration)',
  // An early exploration with its own colours. Hidden from the component list Claude reads.
  tags: ['!manifest'],
  parameters: { layout: 'fullscreen' }
}
export default meta
type Story = StoryObj

export const EmptyCanvas: Story = {
  name: '1. Empty canvas',
  render: () => (
    <Frame>
      <Canvas width={900} height={420}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
            color: T.muted,
            fontFamily: T.font
          }}
        >
          <div style={{ fontSize: 15 }}>No nodes yet.</div>
          <div style={{ fontSize: 12, marginTop: 4 }}>Add a node, or add an entry point to start from.</div>
        </div>
      </Canvas>
    </Frame>
  )
}

// ---------------------------------------------------------------------------
// Story: simple linear pipeline
// ---------------------------------------------------------------------------

export const LinearPipeline: Story = {
  name: '2. Linear pipeline',
  render: () => {
    const nodes: NodeSpec[] = [
      {
        id: 'n0',
        x: 60,
        y: 140,
        kind: 'agent',
        name: 'Analyse',
        sub: 'claude-sonnet-5',
        outPorts: [{ id: 'o', type: 'text' }],
        state: 'done'
      },
      {
        id: 'n1',
        x: 260,
        y: 140,
        kind: 'agent',
        name: 'Implement',
        sub: 'claude-sonnet-5',
        inPorts: [{ id: 'i', type: 'text' }],
        outPorts: [{ id: 'o', type: 'agent-output' }],
        state: 'running'
      },
      {
        id: 'n2',
        x: 460,
        y: 140,
        kind: 'command',
        name: 'Test',
        sub: 'pnpm test',
        inPorts: [{ id: 'i', type: 'agent-output' }],
        outPorts: [{ id: 'o', type: 'agent-output' }],
        state: 'waiting'
      },
      {
        id: 'n3',
        x: 660,
        y: 140,
        kind: 'human',
        name: 'Review',
        sub: 'needs-you',
        inPorts: [{ id: 'i', type: 'agent-output' }],
        state: 'waiting'
      }
    ]
    const centers = nodes.map((n) => ({ x: n.x + (n.size ?? 84), y: n.y + (n.size ?? 84) / 2 }))
    const edges = [
      { from: { x: centers[0].x, y: centers[0].y }, to: { x: nodes[1].x, y: centers[1].y } },
      { from: { x: centers[1].x, y: centers[1].y }, to: { x: nodes[2].x, y: centers[2].y } },
      { from: { x: centers[2].x, y: centers[2].y }, to: { x: nodes[3].x, y: centers[3].y } }
    ]
    return (
      <Frame>
        <Canvas width={900} height={340} edges={edges}>
          {nodes.map((n) => (
            <Node key={n.id} node={n} />
          ))}
        </Canvas>
      </Frame>
    )
  }
}

// ---------------------------------------------------------------------------
// Story: parallel branch + join
// ---------------------------------------------------------------------------

export const ParallelBranchJoin: Story = {
  name: '3. Parallel branch + join',
  render: () => {
    const split: NodeSpec = {
      id: 'split',
      x: 60,
      y: 180,
      kind: 'command',
      name: 'Plan',
      sub: 'splits work',
      outPorts: [{ id: 'o', type: 'text', many: true }],
      state: 'done'
    }
    const top: NodeSpec = {
      id: 'top',
      x: 300,
      y: 60,
      kind: 'agent',
      name: 'Build backend',
      inPorts: [{ id: 'i', type: 'text' }],
      outPorts: [{ id: 'o', type: 'agent-output' }],
      state: 'running'
    }
    const bottom: NodeSpec = {
      id: 'bottom',
      x: 300,
      y: 300,
      kind: 'agent',
      name: 'Build frontend',
      inPorts: [{ id: 'i', type: 'text' }],
      outPorts: [{ id: 'o', type: 'agent-output' }],
      state: 'waiting'
    }
    const join: NodeSpec = {
      id: 'join',
      x: 560,
      y: 170,
      kind: 'join',
      name: 'Join',
      sub: 'waits for both branches',
      size: 100,
      inPorts: [
        { id: 'i0', type: 'agent-output' },
        { id: 'i1', type: 'agent-output' }
      ],
      outPorts: [{ id: 'o', type: 'agent-output' }],
      state: 'waiting'
    }
    const c = (n: NodeSpec) => ({ x: n.x + (n.size ?? 84), y: n.y + (n.size ?? 84) / 2 })
    const edges = [
      { from: c(split), to: { x: top.x, y: c(top).y } },
      { from: c(split), to: { x: bottom.x, y: c(bottom).y } },
      { from: c(top), to: { x: join.x, y: join.y + (join.size ?? 84) * 0.3 } },
      { from: c(bottom), to: { x: join.x, y: join.y + (join.size ?? 84) * 0.7 } }
    ]
    return (
      <Frame>
        <div style={{ color: T.muted, fontFamily: T.font, fontSize: 12, marginBottom: 8 }}>
          The join node is visually distinct (square-but-wider, two separate stacked input ports, "waits for
          both branches" sub-label) so it reads as a convergence point, not just another command step.
        </div>
        <Canvas width={900} height={420} edges={edges}>
          <Node node={split} />
          <Node node={top} />
          <Node node={bottom} />
          <Node node={join} />
        </Canvas>
      </Frame>
    )
  }
}

// ---------------------------------------------------------------------------
// Story: node with a locked rule, vs. overridable / recommended
// ---------------------------------------------------------------------------

export const RuleTiers: Story = {
  name: '4. Rule tiers on a node (locked / overridable / recommended)',
  render: () => {
    const node: NodeSpec = {
      id: 'n',
      x: 80,
      y: 60,
      kind: 'command',
      name: 'Open PR',
      size: 96,
      inPorts: [{ id: 'i', type: 'agent-output' }],
      outPorts: [{ id: 'o', type: 'pr' }],
      state: 'waiting',
      rules: [
        { id: 'r1', text: 'No new dependencies', tier: 'locked' },
        { id: 'r2', text: 'Diff under 400 lines', tier: 'overridable' },
        { id: 'r3', text: 'Prefer small, focused commits', tier: 'recommended' }
      ]
    }
    return (
      <Frame>
        <div style={{ color: T.muted, fontFamily: T.font, fontSize: 12, marginBottom: 12, maxWidth: 500 }}>
          Locked: lock icon, solid border, filled chip — can never be bypassed. Overridable: unlock icon, dashed
          border, carries an inline "Override" action. Recommended: flag icon, dotted border, slightly muted —
          advisory only, no override action needed because nothing blocks on it.
        </div>
        <Canvas width={700} height={320}>
          <Node node={node} />
        </Canvas>
      </Frame>
    )
  }
}

// ---------------------------------------------------------------------------
// Story: dragging an edge between incompatible port types -> refusal
// ---------------------------------------------------------------------------

export const IncompatibleEdgeRefusal: Story = {
  name: '5. Incompatible edge — refused with plain-English reason',
  render: () => {
    function Demo(): React.JSX.Element {
      const [pending, setPending] = useState<{ nodeId: string; side: 'in' | 'out'; portId: string; type: string } | null>(
        null
      )
      const [refusal, setRefusal] = useState<string | null>(null)
      const [connected, setConnected] = useState(false)

      const left: NodeSpec = {
        id: 'left',
        x: 80,
        y: 140,
        kind: 'command',
        name: 'Run tests',
        outPorts: [{ id: 'o', type: 'text' }],
        state: 'done'
      }
      const right: NodeSpec = {
        id: 'right',
        x: 420,
        y: 140,
        kind: 'human',
        name: 'Review PR',
        inPorts: [{ id: 'i', type: 'pr' }],
        state: 'waiting'
      }

      function clickPort(nodeId: string, side: 'in' | 'out', portId: string, type: string): void {
        setRefusal(null)
        if (!pending) {
          setPending({ nodeId, side, portId, type })
          return
        }
        if (pending.nodeId === nodeId) {
          setPending(null)
          return
        }
        // Compatible iff same type or either side is 'any'.
        const compatible = pending.type === type || pending.type === 'any' || type === 'any'
        if (compatible) {
          setConnected(true)
          setPending(null)
        } else {
          // Exact refusal copy — see implementation notes. Names the two
          // node names and the two types in plain English, no raw type names
          // like "PortType mismatch".
          const [srcName, srcType, dstName, dstType] =
            pending.side === 'out' ? [left.name, pending.type, right.name, type] : [right.name, type, left.name, pending.type]
          setRefusal(`Can't connect: ${srcName} produces ${srcType}, but ${dstName} expects ${dstType}.`)
          setPending(null)
        }
      }

      return (
        <Frame>
          <div style={{ color: T.muted, fontFamily: T.font, fontSize: 12, marginBottom: 8, maxWidth: 560 }}>
            Click the "text" output port on "Run tests", then click the "pr" input port on "Review PR" to see the
            refusal. Click two matching-type ports instead to see a successful connection.
          </div>
          <Canvas width={700} height={320}>
            <Node
              node={left}
              onPortClick={(side, portId) => clickPort('left', side, portId, 'text')}
              highlightPortId={pending?.nodeId === 'left' ? pending.portId : undefined}
            />
            <Node
              node={right}
              onPortClick={(side, portId) => clickPort('right', side, portId, 'pr')}
              highlightPortId={pending?.nodeId === 'right' ? pending.portId : undefined}
            />
          </Canvas>
          {refusal && (
            <div
              role="alert"
              style={{
                marginTop: 12,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 12px',
                border: `1px solid ${T.failed}`,
                color: T.ink,
                background: `${T.failed}22`,
                fontFamily: T.font,
                fontSize: 13
              }}
            >
              <X size={14} color={T.failed} />
              {refusal}
              <button
                onClick={() => setRefusal(null)}
                style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer' }}
                aria-label="Dismiss"
              >
                <X size={12} />
              </button>
            </div>
          )}
          {connected && (
            <div style={{ marginTop: 12, color: T.done, fontFamily: T.font, fontSize: 13 }}>
              <Check size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Connected.
            </div>
          )}
        </Frame>
      )
    }
    return <Demo />
  }
}

// ---------------------------------------------------------------------------
// Story: override-reason prompt
// ---------------------------------------------------------------------------

export const OverrideReasonPrompt: Story = {
  name: '6. Override-reason prompt (empty reason blocked)',
  render: () => {
    function Demo(): React.JSX.Element {
      const [open, setOpen] = useState(false)
      const [reason, setReason] = useState('')
      const [error, setError] = useState(false)
      const [overridden, setOverridden] = useState<string | null>(null)

      const rule: RuleSpec = { id: 'r2', text: 'Diff under 400 lines', tier: 'overridable' }

      function submit(): void {
        if (reason.trim() === '') {
          setError(true)
          return
        }
        setOverridden(reason.trim())
        setOpen(false)
        setReason('')
        setError(false)
      }
      function cancel(): void {
        setOpen(false)
        setReason('')
        setError(false)
      }

      return (
        <Frame>
          <div style={{ color: T.muted, fontFamily: T.font, fontSize: 12, marginBottom: 12, maxWidth: 560 }}>
            Clicking "Override" opens an inline panel under the rule — not a modal/card, per docs/DESIGN.md. Typing
            nothing and clicking "Override" shows an inline error and does not close the panel or record anything.
            "Cancel" discards and closes without recording anything.
          </div>
          <div style={{ width: 420, fontFamily: T.font }}>
            <RuleBadge rule={rule} onOverrideClick={() => setOpen(true)} />
            {open && (
              <div style={{ marginTop: 8, paddingLeft: 12, borderLeft: `2px solid ${T.line}` }}>
                <label style={{ display: 'block', fontSize: 12, color: T.muted, marginBottom: 4 }}>
                  Why is it safe to skip this rule right now?
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value)
                    if (error) setError(false)
                  }}
                  rows={2}
                  style={{
                    width: '100%',
                    background: T.floor,
                    border: `1px solid ${error ? T.failed : T.line}`,
                    color: T.ink,
                    fontFamily: T.font,
                    fontSize: 13,
                    padding: 6,
                    resize: 'vertical'
                  }}
                />
                {error && (
                  <div style={{ color: T.failed, fontSize: 12, marginTop: 4 }}>A reason is required.</div>
                )}
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button
                    onClick={submit}
                    style={{
                      background: T.running,
                      border: 'none',
                      color: T.floor,
                      padding: '6px 14px',
                      fontFamily: T.font,
                      cursor: 'pointer'
                    }}
                  >
                    Override
                  </button>
                  <button
                    onClick={cancel}
                    style={{
                      background: 'transparent',
                      border: `1px solid ${T.muted}`,
                      color: T.muted,
                      padding: '6px 14px',
                      fontFamily: T.font,
                      cursor: 'pointer'
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {overridden && !open && (
              <div style={{ marginTop: 8, fontSize: 12, color: T.needsYou, paddingLeft: 12 }}>
                Overridden: "{overridden}"
              </div>
            )}
          </div>
        </Frame>
      )
    }
    return <Demo />
  }
}

// ---------------------------------------------------------------------------
// Story: entry-point management — empty and populated
// ---------------------------------------------------------------------------

interface EntryPointSpec {
  id: string
  kind: 'manual' | 'pipeline' | 'event' | 'schedule'
  targetNode: string
  defaultInputItems: string[]
}

const ENTRY_KIND_META: Record<EntryPointSpec['kind'], { label: string; Icon: LucideIcon }> = {
  manual: { label: 'Manual', Icon: User },
  pipeline: { label: 'Pipeline handoff', Icon: GitBranch },
  event: { label: 'Event', Icon: Zap },
  schedule: { label: 'Schedule', Icon: Clock }
}

function EntryPointRow({
  entry,
  nodeNames,
  onChange,
  onRemove
}: {
  entry: EntryPointSpec
  nodeNames: string[]
  onChange: (e: EntryPointSpec) => void
  onRemove: () => void
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const meta = ENTRY_KIND_META[entry.kind]
  return (
    <div style={{ borderBottom: `1px solid ${T.line}`, padding: '10px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: T.font, color: T.ink, fontSize: 13 }}>
        <meta.Icon size={14} />
        <span style={{ width: 130 }}>{meta.label}</span>
        <span style={{ color: T.muted }}>→</span>
        <span style={{ flex: 1 }}>{entry.targetNode}</span>
        <div style={{ display: 'flex', gap: 4 }}>
          {entry.defaultInputItems.map((item, i) => (
            <span
              key={i}
              style={{
                fontSize: 11,
                color: T.muted,
                border: `1px solid ${T.line}`,
                borderRadius: 3,
                padding: '1px 6px'
              }}
            >
              {item}
            </span>
          ))}
        </div>
        <button
          onClick={() => setEditing((v) => !v)}
          style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 12 }}
        >
          Edit
        </button>
        <button
          onClick={onRemove}
          aria-label={`Remove entry point: ${meta.label} -> ${entry.targetNode}`}
          style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer' }}
        >
          <X size={14} />
        </button>
      </div>
      {editing && (
        <div style={{ display: 'flex', gap: 10, marginTop: 8, paddingLeft: 24, fontFamily: T.font, fontSize: 12 }}>
          <select
            value={entry.kind}
            onChange={(e) => onChange({ ...entry, kind: e.target.value as EntryPointSpec['kind'] })}
            style={{ background: T.floor, color: T.ink, border: `1px solid ${T.line}`, padding: '4px 6px' }}
          >
            {Object.entries(ENTRY_KIND_META).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            value={entry.targetNode}
            onChange={(e) => onChange({ ...entry, targetNode: e.target.value })}
            style={{ background: T.floor, color: T.ink, border: `1px solid ${T.line}`, padding: '4px 6px' }}
          >
            {nodeNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <input
            placeholder="Default input items, comma-separated"
            defaultValue={entry.defaultInputItems.join(', ')}
            onBlur={(e) =>
              onChange({
                ...entry,
                defaultInputItems: e.target.value
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              })
            }
            style={{ background: T.floor, color: T.ink, border: `1px solid ${T.line}`, padding: '4px 6px', flex: 1 }}
          />
        </div>
      )}
    </div>
  )
}

function EntryPointList({ initial }: { initial: EntryPointSpec[] }): React.JSX.Element {
  const [entries, setEntries] = useState(initial)
  const nodeNames = ['Analyse', 'Implement', 'Test', 'Review']
  return (
    <div style={{ width: 560, fontFamily: T.font }}>
      {entries.length === 0 && (
        <div style={{ color: T.muted, fontSize: 13, padding: '10px 0' }}>No entry points yet.</div>
      )}
      {entries.map((e) => (
        <EntryPointRow
          key={e.id}
          entry={e}
          nodeNames={nodeNames}
          onChange={(next) => setEntries((prev) => prev.map((x) => (x.id === next.id ? next : x)))}
          onRemove={() => setEntries((prev) => prev.filter((x) => x.id !== e.id))}
        />
      ))}
      <button
        onClick={() =>
          setEntries((prev) => [
            ...prev,
            { id: crypto.randomUUID(), kind: 'manual', targetNode: nodeNames[0], defaultInputItems: [] }
          ])
        }
        style={{
          marginTop: 10,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'transparent',
          border: `1px dashed ${T.muted}`,
          color: T.muted,
          padding: '6px 12px',
          cursor: 'pointer',
          fontFamily: T.font,
          fontSize: 12
        }}
      >
        <Plus size={12} /> Add entry point
      </button>
    </div>
  )
}

export const EntryPointsEmpty: Story = {
  name: '7a. Entry points — empty',
  render: () => (
    <Frame>
      <EntryPointList initial={[]} />
    </Frame>
  )
}

export const EntryPointsPopulated: Story = {
  name: '7b. Entry points — populated',
  render: () => (
    <Frame>
      <EntryPointList
        initial={[
          { id: '1', kind: 'manual', targetNode: 'Analyse', defaultInputItems: [] },
          { id: '2', kind: 'event', targetNode: 'Implement', defaultInputItems: ['issue url'] },
          { id: '3', kind: 'schedule', targetNode: 'Test', defaultInputItems: [] },
          { id: '4', kind: 'pipeline', targetNode: 'Review', defaultInputItems: ['diff', 'test result'] }
        ]}
      />
    </Frame>
  )
}

// ---------------------------------------------------------------------------
// Story: live run-state overlay on nodes
// ---------------------------------------------------------------------------

export const RunStateOverlay: Story = {
  name: '8. Live run-state overlay',
  render: () => {
    const states: RunState[] = ['waiting', 'running', 'done', 'needs-you', 'failed']
    const nodes: NodeSpec[] = states.map((s, i) => ({
      id: `n${i}`,
      x: 40 + i * 160,
      y: 80,
      kind: 'agent',
      name: s ?? '',
      state: s
    }))
    return (
      <Frame>
        <div style={{ color: T.muted, fontFamily: T.font, fontSize: 12, marginBottom: 12 }}>
          State lamp colours reuse docs/DESIGN.md exactly: waiting {T.waiting}, running {T.running}, done {T.done},
          needs-you {T.needsYou}, failed {T.failed}. No new state vocabulary or colours introduced.
        </div>
        <Canvas width={850} height={260}>
          {nodes.map((n) => (
            <Node key={n.id} node={n} />
          ))}
        </Canvas>
      </Frame>
    )
  }
}

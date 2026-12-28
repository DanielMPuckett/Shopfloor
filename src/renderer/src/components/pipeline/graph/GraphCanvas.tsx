import * as React from 'react'
import { X, Check } from 'lucide-react'
import type { Edge, GraphNode, Port as PortSpec, PerItemStep } from '@shared/pipeline-types'
import { arePortTypesCompatible } from '@shared/pipeline-graph'
import { IPC_CHANNELS } from '@shared/ipc-types'
import { T, STATE_COLOR, type GraphRunState, alpha } from './tokens'
import { nodeShapeKind, SHAPE_STYLE, nodeSize, portOffset } from './shapes'
import { layoutGraph } from './layout'
import { GraphPort } from './Port'
import { RuleBadge } from './RuleBadge'
import {
  MANY_INTO_ONE_THRESHOLD,
  ManyIntoOneCallout,
  computeManyIntoOnePortCounts,
  manyIntoOnePortKey,
  useManyIntoOneDismissal
} from './ManyIntoOneAssistant'

interface PendingPortEnd {
  nodeId: string
  side: 'in' | 'out'
  portId: string
  port: PortSpec
}

interface PendingGate {
  runId: string
  stepName: string
}

export interface GraphCanvasProps {
  nodes: GraphNode[]
  edges: Edge[]
  onChangeGraph: (nodes: GraphNode[], edges: Edge[]) => void
  // M2-07: accepting the many-into-one recommendation for a given node.
  // Omitted entirely in the handful of places (e.g. the generated-pipeline
  // preview) that don't have a pipeline name to convert against yet — the
  // callout simply isn't rendered in that case (see usage below).
  onConvertToPerItem?: (nodeId: string) => void
}

const REFUSAL_AUTO_DISMISS_MS = 7000

/** Where an edge meets a node: the middle of the port it uses. */
function edgeAnchor(pos: { x: number; y: number }, node: GraphNode, side: 'in' | 'out', portId: string): { x: number; y: number } {
  const size = nodeSize(node)
  const ports = side === 'in' ? node.inputPorts : node.outputPorts
  const index = ports.findIndex((p) => p.id === portId)
  const y = index === -1 ? size / 2 : portOffset(size, index, ports.length)
  return { x: side === 'in' ? pos.x : pos.x + size, y: pos.y + y }
}

export function GraphCanvas({
  nodes,
  edges,
  onChangeGraph,
  onConvertToPerItem
}: GraphCanvasProps): React.JSX.Element {
  const [pendingEnd, setPendingEnd] = React.useState<PendingPortEnd | null>(null)
  const [refusal, setRefusal] = React.useState<string | null>(null)
  const [justConnected, setJustConnected] = React.useState(false)
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null)
  const [runStates, setRunStates] = React.useState<Map<string, GraphRunState>>(new Map())
  // Keyed by `${nodeId}:${ruleId}` — a stop gate currently paused on exactly
  // this node's rule, awaiting a bypass decision (M1-07/M1-06).
  const [pendingOverrides, setPendingOverrides] = React.useState<Map<string, PendingGate>>(new Map())
  const [overrideNotes, setOverrideNotes] = React.useState<Map<string, string>>(new Map())

  const nodesById = React.useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const stepNameToNodeId = React.useMemo(
    () => new Map(nodes.map((n) => [n.step.name, n.id])),
    [nodes]
  )
  const positions = React.useMemo(() => layoutGraph(nodes, edges), [nodes, edges])

  // M2-07 — builder assistant: many-into-one detection & recommendation.
  // `manyIntoOnePortCounts` is the single live source of truth, recomputed
  // whenever nodes/edges change; `useManyIntoOneDismissal` layers the
  // sticky, session-only dismiss behavior on top (see that hook's own
  // comment for the exact reset rule).
  const manyIntoOnePortCounts = React.useMemo(
    () => computeManyIntoOnePortCounts(nodes, edges),
    [nodes, edges]
  )
  const { isDismissed, dismiss: dismissManyIntoOne } = useManyIntoOneDismissal(manyIntoOnePortCounts)

  // Clear state tied to the pipeline when it (or the active pipeline) changes.
  React.useEffect(() => {
    setPendingEnd(null)
    setRefusal(null)
  }, [nodes, edges])

  React.useEffect(() => {
    if (refusal == null) return
    const timer = setTimeout(() => setRefusal(null), REFUSAL_AUTO_DISMISS_MS)
    return () => clearTimeout(timer)
  }, [refusal])

  React.useEffect(() => {
    if (!justConnected) return
    const timer = setTimeout(() => setJustConnected(false), 2500)
    return () => clearTimeout(timer)
  }, [justConnected])

  // Live run-state lamps + pending rule-override detection. The builder has
  // no runId of its own (unlike MissionHUD, which is handed one for a
  // specific task) — events are matched to nodes rendered on this canvas by
  // step name / nodeId, the same identifiers runner.ts already sends on
  // every RUN_* event, rather than by filtering on a particular run.
  React.useEffect(() => {
    const ipc = window.electron.ipcRenderer

    function onStepStarted(_e: unknown, payload: unknown): void {
      const p = payload as { stepName?: string }
      if (p.stepName == null || !stepNameToNodeId.has(p.stepName)) return
      setRunStates((prev) => new Map(prev).set(p.stepName as string, 'running'))
    }

    function onStepCompleted(_e: unknown, payload: unknown): void {
      const p = payload as { stepName?: string; success?: boolean }
      if (p.stepName == null || !stepNameToNodeId.has(p.stepName)) return
      setRunStates((prev) => new Map(prev).set(p.stepName as string, p.success !== false ? 'done' : 'failed'))
    }

    function onGatePending(_e: unknown, payload: unknown): void {
      const p = payload as {
        runId?: string
        stepName?: string
        kind?: string
        nodeId?: string
        ruleId?: string
      }
      if (p.stepName == null || !stepNameToNodeId.has(p.stepName)) return
      setRunStates((prev) => new Map(prev).set(p.stepName as string, 'needs-you'))
      if (p.kind === 'rule-override' && p.nodeId != null && p.ruleId != null && p.runId != null) {
        const key = `${p.nodeId}:${p.ruleId}`
        setPendingOverrides((prev) => new Map(prev).set(key, { runId: p.runId as string, stepName: p.stepName as string }))
      }
    }

    ipc.on(IPC_CHANNELS.RUN_STEP_STARTED, onStepStarted)
    ipc.on(IPC_CHANNELS.RUN_STEP_COMPLETED, onStepCompleted)
    ipc.on(IPC_CHANNELS.RUN_GATE_PENDING, onGatePending)
    return () => {
      ipc.removeListener(IPC_CHANNELS.RUN_STEP_STARTED, onStepStarted)
      ipc.removeListener(IPC_CHANNELS.RUN_STEP_COMPLETED, onStepCompleted)
      ipc.removeListener(IPC_CHANNELS.RUN_GATE_PENDING, onGatePending)
    }
  }, [stepNameToNodeId])

  function handlePortClick(nodeId: string, side: 'in' | 'out', port: PortSpec): void {
    setRefusal(null)
    if (pendingEnd == null) {
      setPendingEnd({ nodeId, side, portId: port.id, port })
      return
    }
    // Clicking the same port again cancels the pending attempt.
    if (pendingEnd.nodeId === nodeId && pendingEnd.portId === port.id) {
      setPendingEnd(null)
      return
    }
    // Two clicks on the same side (two outputs, or two inputs) restart the
    // attempt from the second click rather than silently doing nothing.
    if (pendingEnd.side === side) {
      setPendingEnd({ nodeId, side, portId: port.id, port })
      return
    }

    const source = pendingEnd.side === 'out' ? pendingEnd : { nodeId, side, portId: port.id, port }
    const target = pendingEnd.side === 'out' ? { nodeId, side, portId: port.id, port } : pendingEnd
    const sourceNode = nodesById.get(source.nodeId)
    const targetNode = nodesById.get(target.nodeId)
    setPendingEnd(null)
    if (sourceNode == null || targetNode == null) return
    if (sourceNode === targetNode) {
      setRefusal(`Can't connect ${sourceNode.name} to itself.`)
      return
    }

    if (arePortTypesCompatible(source.port.type, target.port.type)) {
      const newEdge: Edge = {
        id: `edge-${crypto.randomUUID()}`,
        sourceNodeId: source.nodeId,
        sourcePortId: source.portId,
        targetNodeId: target.nodeId,
        targetPortId: target.portId
      }
      onChangeGraph(nodes, [...edges, newEdge])
      setJustConnected(true)
    } else {
      // Exact refusal copy from the approved UX exploration — names both
      // nodes and both port types in plain English, never a raw type error.
      setRefusal(
        `Can't connect: ${sourceNode.name} produces ${source.port.type}, but ${targetNode.name} expects ${target.port.type}.`
      )
    }
  }

  async function submitOverride(nodeId: string, ruleId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
    const gate = pendingOverrides.get(`${nodeId}:${ruleId}`)
    if (gate == null) {
      return { ok: false, error: 'No run is currently paused on this rule to override.' }
    }
    const ok = await window.shopfloor.rules.override(gate.runId, gate.stepName, reason)
    if (ok) {
      setPendingOverrides((prev) => {
        const next = new Map(prev)
        next.delete(`${nodeId}:${ruleId}`)
        return next
      })
      setOverrideNotes((prev) => new Map(prev).set(`${nodeId}:${ruleId}`, reason))
      return { ok: true }
    }
    return { ok: false, error: 'Could not record the override — the run may have already moved on.' }
  }

  const width = Math.max(900, ...nodes.map((n) => (positions.get(n.id)?.x ?? 0) + nodeSize(n) + 160))
  const height = Math.max(360, ...nodes.map((n) => (positions.get(n.id)?.y ?? 0) + nodeSize(n) + 100))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: T.floor }}>
      <div style={{ flex: 1, overflow: 'auto', position: 'relative' }}>
        <div
          style={{
            position: 'relative',
            width,
            height,
            background: `${T.floor} radial-gradient(${alpha(T.ink, 8)} 1.3px, transparent 1.6px)`,
            backgroundSize: '22px 22px'
          }}
        >
          {nodes.length === 0 ? (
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
              <div style={{ fontSize: 'var(--text-sm)' }}>No nodes yet.</div>
              <div style={{ fontSize: 'var(--text-xs)', marginTop: 4 }}>Add a step, or add an entry point to start from.</div>
            </div>
          ) : (
            <>
              <svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
                {edges.map((e) => {
                  const sourceNode = nodesById.get(e.sourceNodeId)
                  const targetNode = nodesById.get(e.targetNodeId)
                  const sourcePos = positions.get(e.sourceNodeId)
                  const targetPos = positions.get(e.targetNodeId)
                  if (sourceNode == null || targetNode == null || sourcePos == null || targetPos == null) return null
                  const from = edgeAnchor(sourcePos, sourceNode, 'out', e.sourcePortId)
                  const to = edgeAnchor(targetPos, targetNode, 'in', e.targetPortId)
                  const mx = (from.x + to.x) / 2
                  const d = `M${from.x} ${from.y} C${mx} ${from.y} ${mx} ${to.y} ${to.x} ${to.y}`
                  return (
                    <React.Fragment key={e.id}>
                      <path d={d} fill="none" stroke={T.line} strokeWidth={6} opacity={0.4} />
                      <path d={d} fill="none" stroke={T.muted} strokeWidth={2} />
                    </React.Fragment>
                  )
                })}
              </svg>
              {nodes.map((node) => {
                const pos = positions.get(node.id) ?? { x: 40, y: 40 }
                const size = nodeSize(node)
                const kind = nodeShapeKind(node)
                const state = runStates.get(node.step.name) ?? null
                return (
                  <div
                    key={node.id}
                    style={{ position: 'absolute', left: pos.x, top: pos.y, width: size }}
                    onClick={() => setSelectedNodeId((cur) => (cur === node.id ? null : node.id))}
                  >
                    <div
                      style={{
                        position: 'relative',
                        width: size,
                        height: size,
                        background: T.node,
                        border: `2px solid ${selectedNodeId === node.id ? T.ink : T.line}`,
                        boxShadow:
                          selectedNodeId === node.id ? `0 0 0 3px ${alpha(T.running, 20)}` : `0 3px 0 0 ${T.side}`,
                        cursor: 'pointer',
                        ...SHAPE_STYLE[kind]
                      }}
                    >
                      {state != null && (
                        <div
                          title={`State: ${state}`}
                          style={{
                            position: 'absolute',
                            top: -6,
                            right: -6,
                            width: 14,
                            height: 14,
                            borderRadius: '50%',
                            background: STATE_COLOR[state],
                            border: `2px solid ${T.floor}`
                          }}
                        />
                      )}
                      {node.inputPorts.map((p, i) => (
                        <GraphPort
                          key={p.id}
                          side="in"
                          index={i}
                          total={node.inputPorts.length}
                          port={p}
                          size={size}
                          nodeName={node.name}
                          onClick={() => handlePortClick(node.id, 'in', p)}
                          highlighted={pendingEnd?.nodeId === node.id && pendingEnd.portId === p.id}
                          manyIntoOneCount={manyIntoOnePortCounts.get(manyIntoOnePortKey(node.id, p.id))?.count}
                        />
                      ))}
                      {node.outputPorts.map((p, i) => (
                        <GraphPort
                          key={p.id}
                          side="out"
                          index={i}
                          total={node.outputPorts.length}
                          port={p}
                          size={size}
                          nodeName={node.name}
                          onClick={() => handlePortClick(node.id, 'out', p)}
                          highlighted={pendingEnd?.nodeId === node.id && pendingEnd.portId === p.id}
                        />
                      ))}
                    </div>
                    <div style={{ textAlign: 'center', marginTop: 8, fontFamily: T.font, color: T.ink, fontSize: 'var(--text-sm)' }}>
                      {node.name}
                    </div>
                    {kind === 'join' && (
                      <div style={{ textAlign: 'center', fontFamily: T.font, color: T.muted, fontSize: 'var(--text-2xs)' }}>
                        waits for both branches
                      </div>
                    )}
                    {kind === 'per-item' && (
                      <div style={{ textAlign: 'center', fontFamily: T.font, color: T.muted, fontSize: 'var(--text-2xs)' }}>
                        {(node.step as PerItemStep).waitForAll
                          ? 'runs per item · waits for all'
                          : 'runs per item · fires immediately'}
                      </div>
                    )}
                    {node.rules.length > 0 && (
                      <div
                        style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 6, alignItems: 'center' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {node.rules.map((r) => (
                          <RuleBadge
                            key={r.id}
                            rule={r}
                            hasPendingGate={pendingOverrides.has(`${node.id}:${r.id}`)}
                            overriddenNote={overrideNotes.get(`${node.id}:${r.id}`)}
                            onSubmitOverride={(reason) => submitOverride(node.id, r.id, reason)}
                          />
                        ))}
                      </div>
                    )}
                    {/* M2-07 — one callout per over-wired input port (not one
                        combined callout per node), each tracking its own
                        dismiss state independently, anchored directly under
                        this node per the approved design. */}
                    {node.inputPorts.map((p) => {
                      const key = manyIntoOnePortKey(node.id, p.id)
                      const candidate = manyIntoOnePortCounts.get(key)
                      if (candidate == null || candidate.count < MANY_INTO_ONE_THRESHOLD || isDismissed(key)) {
                        return null
                      }
                      return (
                        <div
                          key={p.id}
                          style={{ marginTop: 8 }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <ManyIntoOneCallout
                            nodeName={node.name}
                            count={candidate.count}
                            onAccept={() => onConvertToPerItem?.(node.id)}
                            onDismiss={() => dismissManyIntoOne(key)}
                          />
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </>
          )}
        </div>
      </div>

      {/* Incompatible-edge refusal banner (AC1) — inline below the canvas, not a toast/modal. */}
      {refusal != null && (
        <div
          role="alert"
          style={{
            margin: 12,
            display: 'inline-flex',
            alignSelf: 'flex-start',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            border: `1px solid ${T.failed}`,
            color: T.ink,
            background: alpha(T.failed, 13),
            fontFamily: T.font,
            fontSize: 'var(--text-sm)'
          }}
        >
          <X size={14} color={T.failed} />
          {refusal}
          <button
            type="button"
            onClick={() => setRefusal(null)}
            style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer' }}
            aria-label="Dismiss"
          >
            <X size={12} />
          </button>
        </div>
      )}
      {justConnected && refusal == null && (
        <div style={{ margin: 12, color: T.done, fontFamily: T.font, fontSize: 'var(--text-sm)' }}>
          <Check size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          Connected.
        </div>
      )}
    </div>
  )
}

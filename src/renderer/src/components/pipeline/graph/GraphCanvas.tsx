import * as React from 'react'
import { X, Check } from 'lucide-react'
import type { Edge, GraphNode, Port as PortSpec } from '@shared/pipeline-types'
import { connectionProblem, loopBackEdgeIds, removeEdge } from '@shared/pipeline-graph'
import { IPC_CHANNELS } from '@shared/ipc-types'
import { T, type GraphRunState, alpha } from './tokens'
import { WORK_STATE } from '@components/ui/StateLabel'
import { nodeShapeKind, nodeSize, portOffset, shapePath } from './shapes'
import { stepKind } from '../stepKinds'
import { layoutGraph, RULE_HEIGHT } from './layout'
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
  /** Leave out `selectedNodeId` to let the canvas keep the selection itself. */
  selectedNodeId?: string | null
  onSelectNode?: (nodeId: string | null) => void
  /** Called for the Delete key on a step. */
  onRemoveNode?: (nodeId: string) => void
  /** What stops each step from running, by node id. */
  problems?: Map<string, string[]>
}

/** What a rule's connection means, so that it can be told apart from a plain one. */
function edgeLabel(nodes: GraphNode[], edge: Edge): string | null {
  for (const rule of nodes.find((n) => n.id === edge.sourceNodeId)?.rules ?? []) {
    const { condition } = rule
    const isGrade = condition?.source === 'grade'
    const fails = isGrade ? `below ${condition.threshold}` : 'if it fails'
    if (rule.loopBackEdgeId === edge.id) return `${fails}, ${rule.maxIterations ?? 1} times at most`
    if (rule.fallbackEdgeId === edge.id || rule.thenEdgeId === edge.id) return fails
    if (rule.elseEdgeId === edge.id) return isGrade ? `${condition.threshold} or better` : 'if it passes'
  }
  return null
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
  onConvertToPerItem,
  selectedNodeId: selectedFromOutside,
  onSelectNode,
  onRemoveNode,
  problems
}: GraphCanvasProps): React.JSX.Element {
  const [pendingEnd, setPendingEnd] = React.useState<PendingPortEnd | null>(null)
  const [refusal, setRefusal] = React.useState<string | null>(null)
  const [justConnected, setJustConnected] = React.useState(false)
  const [ownSelection, setOwnSelection] = React.useState<string | null>(null)
  const selectedNodeId = selectedFromOutside !== undefined ? selectedFromOutside : ownSelection
  const select = (nodeId: string | null): void => {
    setOwnSelection(nodeId)
    onSelectNode?.(nodeId)
  }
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

  // A step picked from somewhere else, such as a link from a run, may be out of view.
  React.useEffect(() => {
    if (selectedNodeId == null) return
    document.querySelector(`[data-node-id="${CSS.escape(selectedNodeId)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedNodeId])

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

    const joined = {
      sourceNodeId: source.nodeId,
      sourcePortId: source.portId,
      targetNodeId: target.nodeId,
      targetPortId: target.portId
    }
    const problem = connectionProblem(nodes, edges, joined)
    if (problem != null) {
      setRefusal(problem)
      return
    }
    onChangeGraph(nodes, [...edges, { id: `edge-${crypto.randomUUID()}`, ...joined }])
    setJustConnected(true)
  }

  function handleRemoveEdge(edgeId: string): void {
    const next = removeEdge({ steps: [], nodes, edges }, edgeId)
    onChangeGraph(next.nodes ?? [], next.edges ?? [])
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

  const back = loopBackEdgeIds(nodes)
  const bottomOf = (n: GraphNode): number => (positions.get(n.id)?.y ?? 0) + nodeSize(n)
  // Connections that go back run below every step and its labels.
  const returnY = Math.max(0, ...nodes.map((n) => bottomOf(n) + n.rules.length * RULE_HEIGHT)) + 84
  const width = Math.max(0, ...nodes.map((n) => (positions.get(n.id)?.x ?? 0) + nodeSize(n) + 100))
  const height = returnY + (back.size > 0 ? 40 : 0)

  const lines = edges.flatMap((e) => {
    const sourceNode = nodesById.get(e.sourceNodeId)
    const targetNode = nodesById.get(e.targetNodeId)
    const sourcePos = positions.get(e.sourceNodeId)
    const targetPos = positions.get(e.targetNodeId)
    if (sourceNode == null || targetNode == null || sourcePos == null || targetPos == null) return []
    const label = edgeLabel(nodes, e)
    const name = `${sourceNode.name} to ${targetNode.name}`
    if (back.has(e.id)) {
      // Runs through the gaps between columns, clear of the steps and their names.
      const from = edgeAnchor(sourcePos, sourceNode, 'out', e.sourcePortId)
      const to = edgeAnchor(targetPos, targetNode, 'in', e.targetPortId)
      const x1 = from.x + 58
      const x2 = Math.max(8, to.x - 58)
      const d = `M${from.x} ${from.y}H${x1}V${returnY}H${x2}V${to.y}H${to.x}`
      return [{ id: e.id, d, label, name, isBack: true, x: (x1 + x2) / 2, y: returnY }]
    }
    const from = edgeAnchor(sourcePos, sourceNode, 'out', e.sourcePortId)
    const to = edgeAnchor(targetPos, targetNode, 'in', e.targetPortId)
    const mx = (from.x + to.x) / 2
    const d = `M${from.x} ${from.y} C${mx} ${from.y} ${mx} ${to.y} ${to.x} ${to.y}`
    return [{ id: e.id, d, label, name, isBack: false, x: mx, y: (from.y + to.y) / 2 }]
  })

  return (
    <div className="flex h-full flex-col bg-floor">
      <div className="floor-grid min-h-0 flex-1 overflow-auto" onClick={() => select(null)}>
        <div className="relative" style={{ width, height, minWidth: '100%', minHeight: '100%' }}>
          {nodes.length === 0 ? (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-text-muted">No steps yet.</p>
          ) : (
            <>
              <svg width={width} height={height} aria-hidden="true" className="pointer-events-none absolute left-0 top-0">
                {lines.map(({ id, d, label, isBack }) => (
                  <React.Fragment key={id}>
                    {!isBack && <path d={d} fill="none" stroke={T.line} strokeWidth={6} opacity={0.4} />}
                    <path
                      d={d}
                      fill="none"
                      stroke={T.muted}
                      strokeWidth={2}
                      strokeDasharray={isBack ? '2 8' : label != null ? '6 5' : undefined}
                      strokeLinecap="round"
                    />
                  </React.Fragment>
                ))}
              </svg>
              {lines.map(({ id, label, name, x, y }) => (
                <div
                  key={id}
                  className="group absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                  style={{ left: x, top: y, minWidth: 36, minHeight: 36 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {label != null && <span className="whitespace-nowrap bg-floor px-1 text-xs text-text-muted">{label}</span>}
                  <button
                    type="button"
                    aria-label={`Remove the connection from ${name}`}
                    title="Remove connection"
                    onClick={() => handleRemoveEdge(id)}
                    className="flex size-6 items-center justify-center rounded-full border border-border bg-bg-raised text-text opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
              ))}
              {nodes.map((node) => {
                const pos = positions.get(node.id) ?? { x: 40, y: 40 }
                const size = nodeSize(node)
                const kind = nodeShapeKind(node)
                const { icon: Icon, label: kindLabel, summary } = stepKind(node.step)
                const state = runStates.get(node.step.name) ?? null
                const problem = problems?.get(node.id)?.[0]
                const selected = selectedNodeId === node.id
                const path = shapePath(kind, size)
                const lit = state === 'running' || state === 'needs-you'
                const outline = lit ? WORK_STATE[state].lamp : selected ? T.ink : T.line
                const sub = problem ?? (state != null ? WORK_STATE[state].label : summary(node.step as Record<string, unknown>))
                return (
                  <div
                    key={node.id}
                    data-node-id={node.id}
                    style={{ position: 'absolute', left: pos.x, top: pos.y, width: size }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ position: 'relative', width: size, height: size }}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={[node.name, kindLabel, state != null ? WORK_STATE[state].label : null, problem].filter(Boolean).join(', ')}
                        className="absolute inset-0 flex items-center justify-center text-text-muted"
                        onClick={() => select(selected ? null : node.id)}
                        onKeyDown={(e) => {
                          if ((e.key === 'Delete' || e.key === 'Backspace') && onRemoveNode != null) {
                            e.preventDefault()
                            onRemoveNode(node.id)
                          }
                        }}
                      >
                        <svg
                          width={size}
                          height={size}
                          aria-hidden="true"
                          className="absolute inset-0 overflow-visible"
                          style={lit ? { filter: `drop-shadow(0 0 10px ${alpha(outline, 60)})` } : undefined}
                        >
                          <path d={path} fill={T.side} transform="translate(0 6)" />
                          {kind === 'per-item' && <path d={path} fill={T.node} stroke={outline} strokeWidth={2} transform="translate(8 -8)" />}
                          <path d={path} fill={T.node} stroke={outline} strokeWidth={selected || lit ? 3 : 2} strokeLinejoin="round" />
                        </svg>
                        <Icon size={26} aria-hidden="true" className="relative" />
                      </button>
                      {state != null && (
                        <span
                          aria-hidden="true"
                          className={state === 'running' ? 'animate-lamp' : undefined}
                          style={{
                            position: 'absolute',
                            top: -4,
                            right: -4,
                            width: 16,
                            height: 16,
                            borderRadius: '50%',
                            background: WORK_STATE[state].lamp,
                            border: `3px solid ${T.floor}`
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
                    <div className="relative left-1/2 mt-3 w-44 -translate-x-1/2 text-center leading-tight">
                      <div className="truncate text-sm font-medium">{node.name}</div>
                      <div className={`truncate text-xs ${problem != null ? 'text-warning' : 'text-text-muted'}`} title={sub}>
                        {sub}
                      </div>
                    </div>
                    {kind === 'join' && (
                      <div style={{ textAlign: 'center', fontFamily: T.font, color: T.muted, fontSize: 'var(--text-2xs)' }}>
                        waits for both branches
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

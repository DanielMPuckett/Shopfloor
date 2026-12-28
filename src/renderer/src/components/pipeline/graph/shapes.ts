import type { GraphNode } from '@shared/pipeline-types'

// One shape per node "kind" — reuses the existing flat-builder convention
// (agent = circle, command = square, decision = diamond, human = hexagon)
// plus the new `join` shape approved in the Phase E UX exploration (wide
// square, read off a node having 2+ input ports rather than a dedicated
// field — the graph model has no node "kind" of its own, only a step type,
// so a join is recognized structurally instead of invented as new state).
// 'per-item' (M2-08) checked ahead of the structural 'join' read below: a
// per-item node commonly has a single input port (it fans a single port's
// items out into N sub-pipeline runs, it doesn't itself join several edges),
// so it needs its own explicit case rather than falling through to 'join'
// only when it happens to have 2+ input ports.
// 'tool': a Shopfloor tool run as a step. It has one port per item type it can
// take or make, all optional, so several inputs do not make it a join.
export type NodeShapeKind = 'tool' | 'agent' | 'command' | 'decision' | 'human' | 'join' | 'per-item'

export function nodeShapeKind(node: GraphNode): NodeShapeKind {
  if (node.step.type === 'per-item') return 'per-item'
  if (node.step.type === 'custom' && String(node.step.exec).startsWith('shopfloor tool ')) return 'tool'
  if (node.inputPorts.length > 1) return 'join'
  switch (node.step.type) {
    case 'invoke-model':
      return 'agent'
    case 'human-gate':
      return 'human'
    case 'if-grade-below':
      return 'decision'
    default:
      return 'command'
  }
}

/** The outline of each kind as an SVG path filling a square of the given size. Drawn, not clipped, so ports and lamps can sit on the edge. */
export function shapePath(kind: NodeShapeKind, size: number): string {
  const s = size
  const h = s / 2
  switch (kind) {
    case 'agent':
      return `M0 ${h}a${h} ${h} 0 1 0 ${s} 0a${h} ${h} 0 1 0 ${-s} 0`
    case 'decision':
      return `M${h} 0L${s} ${h}L${h} ${s}L0 ${h}z`
    case 'human':
      return `M${s / 4} ${s * 0.07}H${s * 0.75}L${s} ${h}L${s * 0.75} ${s * 0.93}H${s / 4}L0 ${h}z`
    default:
      return `M0 0H${s}V${s}H0z`
  }
}

/** Room for one port, so that ports on a tool with many item types don't overlap. */
const PORT_SPACE = 26

export function nodeSize(node: GraphNode): number {
  const kind = nodeShapeKind(node)
  if (kind === 'tool') {
    return Math.max(84, (Math.max(node.inputPorts.length, node.outputPorts.length) + 1) * PORT_SPACE)
  }
  return kind === 'join' ? 104 : 84
}

/** Distance from the top of a node to the middle of one of its ports. */
export function portOffset(size: number, index: number, total: number): number {
  return (size / (total + 1)) * (index + 1)
}

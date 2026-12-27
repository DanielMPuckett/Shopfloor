import type * as React from 'react'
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
export type NodeShapeKind = 'agent' | 'command' | 'decision' | 'human' | 'join' | 'per-item'

export function nodeShapeKind(node: GraphNode): NodeShapeKind {
  if (node.step.type === 'per-item') return 'per-item'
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

// CSS clip-path/border-radius stands in for hand-authored SVG node paths —
// same visual read, far less code. Re-authoring as real SVG paths (as the
// throwaway prototype did) is a reasonable future improvement, not required
// by this ticket.
export const SHAPE_STYLE: Record<NodeShapeKind, React.CSSProperties> = {
  agent: { borderRadius: '50%' },
  command: { borderRadius: 4 },
  decision: { clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)', borderRadius: 0 },
  human: {
    clipPath: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)',
    borderRadius: 0
  },
  join: { borderRadius: 4 },
  // Stacked-cards read (fanning one input into several runs) — distinct from
  // every other shape via outline rather than border/boxShadow, since those
  // two are already used by GraphCanvas for selection/run-state styling and
  // would otherwise get clobbered by this spread.
  'per-item': { borderRadius: 10, outline: '3px dashed currentColor', outlineOffset: 3 }
}

export function nodeSize(node: GraphNode): number {
  return nodeShapeKind(node) === 'join' ? 104 : 84
}

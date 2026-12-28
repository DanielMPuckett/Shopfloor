import type { Edge, GraphNode } from '@shared/pipeline-types'
import { loopBackEdgeIds } from '@shared/pipeline-graph'
import { nodeSize } from './shapes'

export interface NodePosition {
  x: number
  y: number
}

const COL_GAP = 130
const ROW_GAP = 90
const MARGIN = 56
/** Room for each rule shown under a step's name. */
export const RULE_HEIGHT = 28

/**
 * Pure, local auto-layout — the graph model carries no saved node positions
 * (a graph's shape is its nodes/edges/rules, not pixel coordinates), so the
 * canvas derives a simple layered layout: a node's column is its longest
 * distance (in edge hops) from a node with no inbound edges, and nodes sharing a
 * column stack vertically in node order, centred on the tallest column. Edges
 * that loop back don't count, or a loop would push its own start to the right.
 * This is intentionally simple (it doesn't minimise crossings) — good enough to read a
 * pipeline's shape, not a general graph-drawing solution.
 */
export function layoutGraph(nodes: GraphNode[], allEdges: Edge[]): Map<string, NodePosition> {
  const back = loopBackEdgeIds(nodes)
  const edges = allEdges.filter((e) => !back.has(e.id))
  const outboundOf = new Map<string, string[]>()
  const inboundCount = new Map<string, number>()
  for (const n of nodes) inboundCount.set(n.id, 0)
  for (const e of edges) {
    if (!inboundCount.has(e.targetNodeId)) continue
    if (!outboundOf.has(e.sourceNodeId)) outboundOf.set(e.sourceNodeId, [])
    outboundOf.get(e.sourceNodeId)?.push(e.targetNodeId)
    inboundCount.set(e.targetNodeId, (inboundCount.get(e.targetNodeId) ?? 0) + 1)
  }

  const depth = new Map<string, number>()
  const queue: string[] = []
  for (const n of nodes) {
    if ((inboundCount.get(n.id) ?? 0) === 0) {
      depth.set(n.id, 0)
      queue.push(n.id)
    }
  }

  // A node is placed once everything before it is, so each edge points right.
  for (const id of queue) {
    const d = depth.get(id) ?? 0
    for (const targetId of outboundOf.get(id) ?? []) {
      depth.set(targetId, Math.max(depth.get(targetId) ?? 0, d + 1))
      const waitingFor = (inboundCount.get(targetId) ?? 0) - 1
      inboundCount.set(targetId, waitingFor)
      if (waitingFor === 0) queue.push(targetId)
    }
  }

  // Defensive: a node unreached by the pass above (one in a circle that no
  // loop rule explains) still gets a position rather than being dropped.
  for (const n of nodes) if (!depth.has(n.id)) depth.set(n.id, 0)

  const byDepth = new Map<number, string[]>()
  for (const n of nodes) {
    const d = depth.get(n.id) ?? 0
    if (!byDepth.has(d)) byDepth.set(d, [])
    byDepth.get(d)?.push(n.id)
  }

  const positions = new Map<string, NodePosition>()
  const nodesById = new Map(nodes.map((n) => [n.id, n]))
  const sizeOf = (id: string): number => nodeSize(nodesById.get(id) as GraphNode)
  const roomOf = (id: string): number => sizeOf(id) + (nodesById.get(id)?.rules.length ?? 0) * RULE_HEIGHT + ROW_GAP
  const heightOf = (ids: string[]): number => ids.reduce((sum, id) => sum + roomOf(id), -ROW_GAP)
  const tallest = Math.max(0, ...[...byDepth.values()].map(heightOf))
  for (const [d, ids] of byDepth) {
    let y = MARGIN + (tallest - heightOf(ids)) / 2
    for (const id of ids) {
      positions.set(id, { x: MARGIN + d * (84 + COL_GAP), y })
      y += roomOf(id)
    }
  }
  return positions
}

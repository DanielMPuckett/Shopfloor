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

/** The column of each item: its longest distance, in connections, from one that nothing leads to. */
export function columnsOf(ids: string[], links: Array<[from: string, to: string]>): Map<string, number> {
  const outboundOf = new Map<string, string[]>()
  const inboundCount = new Map<string, number>(ids.map((id) => [id, 0]))
  for (const [from, to] of links) {
    if (!inboundCount.has(to)) continue
    outboundOf.set(from, [...(outboundOf.get(from) ?? []), to])
    inboundCount.set(to, (inboundCount.get(to) ?? 0) + 1)
  }

  const queue = ids.filter((id) => inboundCount.get(id) === 0)
  const depth = new Map<string, number>(queue.map((id) => [id, 0]))
  // An item is placed once everything before it is, so each connection points right.
  for (const id of queue) {
    const d = depth.get(id) ?? 0
    for (const to of outboundOf.get(id) ?? []) {
      depth.set(to, Math.max(depth.get(to) ?? 0, d + 1))
      const waitingFor = (inboundCount.get(to) ?? 0) - 1
      inboundCount.set(to, waitingFor)
      if (waitingFor === 0) queue.push(to)
    }
  }

  // Defensive: an item in a circle that nothing explains still gets a position.
  for (const id of ids) if (!depth.has(id)) depth.set(id, 0)
  return depth
}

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
  const depth = columnsOf(nodes.map((n) => n.id), edges.map((e) => [e.sourceNodeId, e.targetNodeId]))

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

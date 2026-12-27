import type { Edge, GraphNode } from '@shared/pipeline-types'
import { nodeSize } from './shapes'

export interface NodePosition {
  x: number
  y: number
}

const COL_GAP = 160
const ROW_GAP = 140
const MARGIN = 40

/**
 * Pure, local auto-layout — the graph model carries no saved node positions
 * (a graph's shape is its nodes/edges/rules, not pixel coordinates), so the
 * canvas derives a simple layered layout: a node's column is its distance
 * (in edge hops) from a node with no inbound edges, and nodes sharing a
 * column stack vertically in node order. This is intentionally simple (not
 * a proper longest-path/crossing-minimizing layout) — good enough to read a
 * pipeline's shape, not a general graph-drawing solution.
 */
export function layoutGraph(nodes: GraphNode[], edges: Edge[]): Map<string, NodePosition> {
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

  // Relax each directed edge at most once — bounds this to O(|E|) and avoids
  // an infinite loop on a cyclic graph (e.g. a loop-back rule's edge).
  const relaxedEdges = new Set<string>()
  let head = 0
  while (head < queue.length) {
    const id = queue[head]
    head += 1
    const d = depth.get(id) ?? 0
    for (const targetId of outboundOf.get(id) ?? []) {
      const key = `${id}->${targetId}`
      if (relaxedEdges.has(key)) continue
      relaxedEdges.add(key)
      const existing = depth.get(targetId)
      if (existing == null) {
        depth.set(targetId, d + 1)
        queue.push(targetId)
      } else if (existing < d + 1) {
        depth.set(targetId, d + 1)
      }
    }
  }

  // Defensive: a node unreached by the pass above (shouldn't happen for a
  // valid graph) still gets a position rather than being dropped.
  for (const n of nodes) if (!depth.has(n.id)) depth.set(n.id, 0)

  const byDepth = new Map<number, string[]>()
  for (const n of nodes) {
    const d = depth.get(n.id) ?? 0
    if (!byDepth.has(d)) byDepth.set(d, [])
    byDepth.get(d)?.push(n.id)
  }

  const positions = new Map<string, NodePosition>()
  const nodesById = new Map(nodes.map((n) => [n.id, n]))
  for (const [d, ids] of byDepth) {
    let y = MARGIN
    for (const id of ids) {
      const node = nodesById.get(id)
      positions.set(id, { x: MARGIN + d * (84 + COL_GAP), y })
      y += (node != null ? nodeSize(node) : 84) + ROW_GAP
    }
  }
  return positions
}

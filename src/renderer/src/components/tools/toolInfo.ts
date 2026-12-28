import type { GraphNode, Port } from '@shared/pipeline-types'

export interface ToolInfo {
  id: string
  name: string
  /** Item types this tool can receive. `any` accepts everything. Every tool also accepts a `task`. */
  accepts: readonly string[]
  /** Item types this tool can make. Every tool also returns the `task` it worked on. */
  produces?: readonly string[]
  /** Ids of the tools a person most often goes to next. */
  worksWith?: readonly string[]
  group?: string
  summary?: string
  /** The command a pipeline step runs, for example `shopfloor tool schematic-editor check-wiring`. */
  command?: string
}

/**
 * The type every tool receives and returns. A task carries the items attached to
 * it, so any two tools can work together even when they share no other type.
 */
export const SHARED_TYPE = 'task'

/** Whether a tool can open this item itself. When it can't, the item goes there attached to a task. */
export function opensItem(type: string, tool: ToolInfo): boolean {
  return type === SHARED_TYPE || tool.accepts.includes(type) || tool.accepts.includes('any')
}

export function toolsAccepting(type: string, tools: readonly ToolInfo[]): ToolInfo[] {
  return tools.filter((tool) => opensItem(type, tool))
}

function port(id: string, type: string): Port {
  // Nothing is required on its own: a step runs on whichever inputs are connected
  return { id, type, minItems: 0, maxItems: null, allowsMixedTypes: false }
}

/** A tool as a pipeline step. The shared task comes first on both sides. */
export function toolNode(tool: ToolInfo, id: string, name = tool.name): GraphNode {
  const types = (list: readonly string[] = []): string[] => [...new Set([SHARED_TYPE, ...list])]
  return {
    id,
    name,
    step: { type: 'custom', name, exec: tool.command ?? `shopfloor tool ${tool.id}` },
    inputPorts: types(tool.accepts).map((type) => port(`in-${type}`, type)),
    outputPorts: types(tool.produces).map((type) => port(`out-${type}`, type)),
    rules: []
  }
}

/** The best way to join two steps: an item made for it if there is one, otherwise the task. */
export function joinPorts(source: GraphNode, target: GraphNode): { from: Port; to: Port } | null {
  const pairs = source.outputPorts.flatMap((from) =>
    target.inputPorts.filter((to) => to.type === from.type).map((to) => ({ from, to }))
  )
  const best = pairs.find((p) => p.from.type !== SHARED_TYPE) ?? pairs[0]
  if (best != null) return best
  const from = source.outputPorts.find((p) => p.type === 'any') ?? source.outputPorts[0]
  const to = target.inputPorts.find((p) => p.type === 'any')
  return from != null && to != null ? { from, to } : null
}

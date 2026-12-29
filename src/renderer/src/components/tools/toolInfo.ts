import type { GraphNode } from '@shared/pipeline-types'
import { joinPorts, SHARED_TYPE, toolPorts, type ToolInfo } from '@shared/tools'

export { joinPorts, SHARED_TYPE, type ToolInfo }

/** Whether a tool can open this item itself. When it can't, the item goes there attached to a task. */
export function opensItem(type: string, tool: ToolInfo): boolean {
  return type === SHARED_TYPE || tool.accepts.includes(type) || tool.accepts.includes('any')
}

export function toolsAccepting(type: string, tools: readonly ToolInfo[]): ToolInfo[] {
  return tools.filter((tool) => opensItem(type, tool))
}

/** A tool as a pipeline step. */
export function toolNode(tool: ToolInfo, id: string, name = tool.name): GraphNode {
  return { id, name, step: { type: 'custom', name, exec: tool.command ?? `shopfloor tool ${tool.id}` }, ...toolPorts(tool), rules: [] }
}

export interface ToolInfo {
  id: string
  name: string
  /** Item types this tool can receive. `any` accepts everything. */
  accepts: readonly string[]
}

export function toolsAccepting(type: string, tools: readonly ToolInfo[]): ToolInfo[] {
  return tools.filter((tool) => tool.accepts.includes(type) || tool.accepts.includes('any'))
}

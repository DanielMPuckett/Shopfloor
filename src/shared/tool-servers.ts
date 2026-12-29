import type { McpServerDefinition } from './pipeline-types'

// Tool servers speak MCP. A project lists the ones it uses under `mcp_servers`
// in shopfloor.yaml, and a step names those its model may call.

/** Every AI tool accepts these, and puts the name in front of the tools' own names. */
export const TOOL_SERVER_NAME = /^[A-Za-z0-9_-]{1,40}$/

export interface ToolServerTool {
  name: string
  description?: string
}

/** The `mcp_servers` of a shopfloor.yaml. Leaves out what is not a server. */
export function parseToolServers(raw: unknown): Record<string, McpServerDefinition> {
  if (raw == null || typeof raw !== 'object') return {}
  const servers: Record<string, McpServerDefinition> = {}
  for (const [name, value] of Object.entries(raw)) {
    const { command, args } = (value ?? {}) as { command?: unknown; args?: unknown }
    if (typeof command !== 'string') continue
    servers[name] = {
      command,
      ...(Array.isArray(args) ? { args: args.filter((arg): arg is string => typeof arg === 'string') } : {})
    }
  }
  return servers
}

/** Reads a command as a person types it. Quotes keep a part with spaces together. */
export function commandFromText(text: string): McpServerDefinition {
  const parts = [...text.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3])
  const [command = '', ...args] = parts
  return { command, ...(args.length > 0 ? { args } : {}) }
}

export function commandToText({ command, args = [] }: McpServerDefinition): string {
  return [command, ...args].map((part) => (/^[^\s"']+$/.test(part) ? part : part.includes('"') ? `'${part}'` : `"${part}"`)).join(' ')
}

import type { McpServerDefinition } from './pipeline-types'

// Tool servers speak MCP. A project lists the ones it uses under `mcp_servers`
// in shopfloor.yaml, and a step names those its model may call.

/** Built into Shopfloor: runs commands in the run's copy of the project. */
export const TERMINAL_SERVER = 'shopfloor-terminal'

/** Shopfloor's own tools, for the AI tools that start their servers themselves. */
export const SHOPFLOOR_SERVER = 'shopfloor'
/** How an agent runs commands when its step uses the Isolated run space. */
export const RUN_COMMAND = 'run_command'
/** A day: how long a tool may wait for a person to allow it. */
export const WAIT_FOR_PERSON_S = 86_400

/** Why a new server can't have this name. The AI tools put it in front of the names of its tools. */
export function toolServerNameProblem(name: string, taken: string[]): string | null {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) return 'Use up to 40 letters, digits, - and _.'
  if (name.toLowerCase().startsWith('shopfloor')) return 'This name is used by Shopfloor itself.'
  return taken.includes(name) ? 'This name is taken.' : null
}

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

import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import type { McpServerDefinition } from '../../shared/provider-types'

// ---------------------------------------------------------------------------
// Codex and Cursor are already agentic CLIs with their own native MCP support
// — rather than running a second tool-call loop on top of a process that
// already loops internally (see mcp/tool-loop.ts for the generic loop other
// providers use), Shopfloor writes the attached servers into each CLI's own
// project-scoped config file format, which it reads on its own at startup.
// ---------------------------------------------------------------------------

/** Narrows the full server-definition dictionary to the names this step actually attached. */
export function resolveAttachedMcpServers(
  serverNames: string[] | undefined,
  definitions: Record<string, McpServerDefinition> | undefined
): Record<string, McpServerDefinition> {
  if (serverNames == null || definitions == null) return {}
  const resolved: Record<string, McpServerDefinition> = {}
  for (const name of serverNames) {
    const definition = definitions[name]
    if (definition != null) resolved[name] = definition
  }
  return resolved
}

// Codex reads MCP servers from `.codex/config.toml`, one [mcp_servers.<name>]
// table per server (https://developers.openai.com/codex/mcp).
export function buildCodexMcpConfigToml(servers: Record<string, McpServerDefinition>): string {
  return Object.entries(servers)
    .map(([name, definition]) => {
      const lines = [`[mcp_servers.${name}]`, `command = ${JSON.stringify(definition.command)}`]
      if (definition.args != null) {
        lines.push(`args = [${definition.args.map((arg) => JSON.stringify(arg)).join(', ')}]`)
      }
      return lines.join('\n')
    })
    .join('\n\n')
}

export async function writeCodexMcpConfig(
  worktreePath: string,
  servers: Record<string, McpServerDefinition>
): Promise<void> {
  const dir = join(worktreePath, '.codex')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'config.toml'), buildCodexMcpConfigToml(servers) + '\n')
}

// Cursor reads MCP servers from `.cursor/mcp.json`, shared with the editor
// (https://docs.cursor.com/cli/mcp).
export function buildCursorMcpConfigJson(servers: Record<string, McpServerDefinition>): string {
  const mcpServers: Record<string, { command: string; args?: string[] }> = {}
  for (const [name, definition] of Object.entries(servers)) {
    mcpServers[name] = { command: definition.command, ...(definition.args != null ? { args: definition.args } : {}) }
  }
  return JSON.stringify({ mcpServers }, null, 2)
}

export async function writeCursorMcpConfig(
  worktreePath: string,
  servers: Record<string, McpServerDefinition>
): Promise<void> {
  const dir = join(worktreePath, '.cursor')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'mcp.json'), buildCursorMcpConfigJson(servers) + '\n')
}

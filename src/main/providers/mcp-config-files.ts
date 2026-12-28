import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import type { McpServerDefinition } from '../../shared/provider-types'

// Codex and Cursor are agentic CLIs with their own MCP support, so Shopfloor
// hands them the attached servers in the form each one reads (for Codex, see
// `mcpArgs` in codex-provider.ts) instead of calling the tools itself.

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

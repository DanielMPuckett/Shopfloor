import type { McpServerDefinition } from '../../shared/provider-types'

// Codex and Grok Build are agentic CLIs with their own MCP support, so Shopfloor
// hands them the attached servers in the form each one reads (`mcpArgs` in
// codex-provider.ts, `agentFile` in grok-provider.ts) instead of calling the
// tools itself.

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

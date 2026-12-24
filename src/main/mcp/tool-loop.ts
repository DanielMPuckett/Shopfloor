import type { AgentMessage, McpTool, McpToolResult } from '../../shared/provider-types'

export type { McpTool, McpToolResult }

// ---------------------------------------------------------------------------
// Generic MCP tool-call loop — shared infrastructure independent of any
// specific provider. A provider emits a `tool-call` AgentMessage; this module
// executes the call against the matching attached tool and produces the
// `tool-result` AgentMessage.
//
// This is the dispatch path for providers without native tool-calling (e.g.
// Ollama on a tool-capable model, which still emits JSON-encoded tool-call
// messages for this loop to parse and execute). Anthropic instead wires the
// same `McpTool` registry into the Claude Agent SDK's own native tool-calling
// (see providers/anthropic.ts) so the SDK's own loop executes the call
// directly, rather than going through this generic parse-and-dispatch path.
// ---------------------------------------------------------------------------

export interface ToolCallPayload {
  id: string
  name: string
  args: Record<string, unknown>
}

/**
 * Providers emit `tool-call` messages with JSON-encoded content in the
 * ToolCallPayload shape. This is the parsing half of that contract.
 */
export function parseToolCall(message: AgentMessage): ToolCallPayload {
  return JSON.parse(message.content) as ToolCallPayload
}

function toToolResultMessage(call: ToolCallPayload, result: McpToolResult): AgentMessage {
  return {
    type: 'tool-result',
    content: JSON.stringify({ id: call.id, name: call.name, content: result.content }),
    timestamp: Date.now(),
    images: result.images
  }
}

function toUnattachedToolErrorMessage(call: ToolCallPayload): AgentMessage {
  return {
    type: 'error',
    content: `No MCP tool named "${call.name}" is attached to this step`,
    timestamp: Date.now()
  }
}

/**
 * Wraps a provider's AgentMessage stream with MCP tool execution. Every
 * message from the provider passes through unchanged; additionally, for
 * every `tool-call` message, the matching tool (by name) is looked up in
 * `tools` and executed, and a `tool-result` message is yielded immediately
 * after (or an `error` message if no attached tool matches the call's name).
 */
export async function* runToolLoop(
  providerStream: AsyncIterable<AgentMessage>,
  tools: Map<string, McpTool>
): AsyncGenerator<AgentMessage> {
  for await (const message of providerStream) {
    yield message
    if (message.type !== 'tool-call') continue

    const call = parseToolCall(message)
    const tool = tools.get(call.name)
    if (tool == null) {
      yield toUnattachedToolErrorMessage(call)
      continue
    }

    const result = await tool.call(call.args)
    yield toToolResultMessage(call, result)
  }
}

// Provider-internal types — not shared with the renderer process

export interface ModelMessage {
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: string
  /** Base64-encoded image data (no data: prefix) — Ollama vision models only. */
  images?: string[]
  /** On an assistant message: the tools the model asked for. */
  tool_calls?: Array<{ function: OllamaToolCall }>
  /** On a tool message: which tool this is the result of. */
  tool_name?: string
}

export interface OllamaToolCall {
  name: string
  arguments: Record<string, unknown>
}

export interface StreamChunk {
  token: string
  done: boolean
  inputTokens?: number
  outputTokens?: number
  toolCalls?: OllamaToolCall[]
  /** The answer stopped because the model's context was full. */
  cutOff?: boolean
}

// Re-export the canonical Provider interface from the shared layer so existing
// imports of `./types` continue to work without change.
export type { Provider } from '../../shared/provider-types'

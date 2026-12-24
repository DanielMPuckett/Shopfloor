// Provider-internal types — not shared with the renderer process

export interface ModelMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
  /** Base64-encoded image data (no data: prefix) — Ollama vision models only. */
  images?: string[]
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
}

// Re-export the canonical Provider interface from the shared layer so existing
// imports of `./types` continue to work without change.
export type { Provider } from '../../shared/provider-types'

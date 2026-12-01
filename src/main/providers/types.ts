// Provider-internal types — not shared with the renderer process

export interface ModelMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
}

export interface StreamChunk {
  token: string
  done: boolean
}

// Re-export the canonical Provider interface from the shared layer so existing
// imports of `./types` continue to work without change.
export type { Provider } from '../../shared/provider-types'

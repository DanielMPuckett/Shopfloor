// Shared provider types — used by both main process and renderer

import type { InvokeModelStep } from './pipeline-types'

export type { InvokeModelStep }

// Context passed to a provider for each pipeline step execution
export interface RunContext {
  taskTitle: string
  taskDescription: string
  runId: string
  worktreePath: string
  portEnv: Record<string, string>
}

export type AgentMessageType = 'token' | 'tool-call' | 'tool-result' | 'error'

export interface AgentMessage {
  type: AgentMessageType
  content: string
  timestamp: number
  inputTokens?: number
  outputTokens?: number
}

// Core provider interface — implemented by any LLM/AI backend
export interface Provider {
  name: string
  execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage>
  ping?(): Promise<boolean>
  listModels?(): string[] | Promise<string[]>
}

// Typed error thrown by providers; includes a user-facing recovery hint
export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly recoveryHint: string,
    public readonly cause?: unknown
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}

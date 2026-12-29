// Shared provider types — used by both main process and renderer

import type { InvokeModelStep, McpServerDefinition } from './pipeline-types'

export type { InvokeModelStep, McpServerDefinition }

export interface RunContextImage {
  name: string
  mediaType: string
  base64Data: string
}

export interface McpToolResult {
  content: string
  images?: Array<{ name: string; dataUrl: string }>
}

export interface McpToolInputSchema {
  type: 'object'
  properties?: Record<string, { type?: string; description?: string }>
  required?: string[]
}

// An attached MCP tool, keyed by name in the pipeline runner's registry.
// Canonical definition lives here (not main/mcp/tool-loop.ts) so providers
// can accept it on RunContext without a shared-module -> main-module import.
export interface McpTool {
  name: string
  /** What the tool does and when to use it, written for the model. */
  description?: string
  /** JSON Schema of the arguments. Without one, models are told it takes none. */
  inputSchema?: McpToolInputSchema
  /** `signal` aborts when the person stops the run. */
  call(args: Record<string, unknown>, signal?: AbortSignal): Promise<McpToolResult>
}

// Context passed to a provider for each pipeline step execution
export interface RunContext {
  taskTitle: string
  taskDescription: string
  /** The items earlier steps passed to this one, ready to put in the prompt. */
  inputText?: string
  runId: string
  worktreePath: string
  /**
   * Set only for a pipeline run's agent steps, whose `worktreePath` is the
   * run's own copy of the project. The agent may then change files and run
   * commands there. Every other caller (grading, authoring help, ...) wants a
   * text answer, so without this a provider must not let the model act.
   */
  canEdit?: boolean
  /**
   * Data that the model has to give after its work. Only for a provider that can
   * hold a model to a JSON Schema: its reply then ends with a ```json block.
   */
  endWith?: { question: string; schema: Record<string, unknown> }
  /** Aborted when the person stops the run. */
  signal?: AbortSignal
  portEnv: Record<string, string>
  /** Images attached to the task, for providers whose model supports vision. */
  images?: RunContextImage[]
  /** MCP tools attached to this step, keyed by name, for providers with native tool-calling support. */
  mcpTools?: Map<string, McpTool>
  /** Connection details for MCP servers attached to this step, for CLIs (Codex, Grok Build) that spawn servers themselves. */
  mcpServerDefinitions?: Record<string, McpServerDefinition>
}

export type AgentMessageType = 'token' | 'tool-call' | 'tool-result' | 'error'

export interface AgentMessage {
  type: AgentMessageType
  content: string
  timestamp: number
  inputTokens?: number
  outputTokens?: number
  images?: Array<{ name: string; dataUrl: string }>
}

// Core provider interface — implemented by any LLM/AI backend
export interface Provider {
  name: string
  execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage>
  ping?(): Promise<boolean>
  // Real, explicit connectivity check — may place a real (billed) call.
  // Only invoked from a user-triggered action, never from the automatic
  // polling sweep that calls ping().
  testConnection?(): Promise<boolean>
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

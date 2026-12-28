import type { Provider, RunContext, AgentMessage } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import type { ModelMessage, OllamaToolCall, StreamChunk } from './types'
import { supportsVision } from './vision'
import { supportsToolCalling } from './tool-calling'
import { buildOcrFallbackText } from '../ocr/extract-text'

interface OllamaTagsResponse {
  models: Array<{ name: string }>
}

interface OllamaStreamLine {
  message?: {
    content: string
    tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> } }>
  }
  done: boolean
  prompt_eval_count?: number
  eval_count?: number
}

interface OllamaToolDefinition {
  type: 'function'
  function: { name: string; description: string; parameters: { type: 'object'; properties: Record<string, never> } }
}

// Known limitation, same as the Anthropic native-tool-calling path: the
// registered McpTool registry carries no argument schema, so each tool is
// declared to Ollama with an empty parameters object.
function buildToolDefinitions(toolNames: string[]): OllamaToolDefinition[] {
  return toolNames.map((name) => ({
    type: 'function',
    function: { name, description: `Shopfloor-attached MCP tool: ${name}`, parameters: { type: 'object', properties: {} } }
  }))
}

export interface OllamaProviderOptions {
  baseUrl?: string
}

export class OllamaProvider implements Provider {
  readonly name = 'ollama'
  readonly baseUrl: string

  constructor(options: OllamaProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? 'http://localhost:11434'
  }

  // ---- Provider interface --------------------------------------------------

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const modelId = step.model.startsWith('ollama/') ? step.model.slice('ollama/'.length) : step.model

    const hasAttachedTools = step.mcp_servers != null && step.mcp_servers.length > 0
    if (hasAttachedTools && !supportsToolCalling(step.model)) {
      throw new ProviderError(
        `Model "${step.model}" does not support tool calling, but this step has MCP tools attached`,
        'ollama',
        'Attach tools only to a tool-calling-capable model (e.g. llama3.1, qwen2.5), or remove mcp_servers from this step'
      )
    }

    const images = context.images ?? []
    const attachImages = images.length > 0 && supportsVision(step.model)

    const inputText = context.inputText != null ? `\n\n${context.inputText}` : ''
    let userContent = `Task: ${context.taskTitle}\n${context.taskDescription}${inputText}\n\nExecute step: ${step.name}`
    // Non-vision models can't see attached images directly — OCR gives them
    // some signal instead of the image being silently dropped. OCR failure
    // (e.g. no network on first use, before the language model is cached) is
    // not fatal: the step proceeds exactly as it did before this fallback
    // existed, with the image dropped.
    if (images.length > 0 && !attachImages) {
      try {
        userContent = `${userContent}\n\n${await buildOcrFallbackText(images)}`
      } catch {
        // fall through with userContent unchanged
      }
    }

    const messages: ModelMessage[] = [
      { role: 'system', content: step.system_prompt ?? '' },
      {
        role: 'user',
        content: userContent,
        ...(attachImages ? { images: images.map((img) => img.base64Data) } : {})
      }
    ]

    const tools =
      hasAttachedTools && context.mcpTools != null ? buildToolDefinitions(Array.from(context.mcpTools.keys())) : undefined

    try {
      for await (const chunk of this.stream(messages, modelId, tools, context.signal)) {
        if (chunk.toolCalls != null) {
          for (const call of chunk.toolCalls) {
            yield {
              type: 'tool-call',
              content: JSON.stringify({ id: crypto.randomUUID(), name: call.name, args: call.arguments }),
              timestamp: Date.now()
            }
          }
          continue
        }
        yield {
          type: 'token',
          content: chunk.token,
          timestamp: Date.now(),
          inputTokens: chunk.inputTokens,
          outputTokens: chunk.outputTokens
        }
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err
      const cause = err instanceof Error ? err.message : String(err)
      throw new ProviderError(
        `Ollama request failed: ${cause}`,
        'ollama',
        'Is Ollama running and is the model name correct? Start Ollama with: ollama serve',
        err
      )
    }
  }

  // ---- Utility methods (not part of Provider interface) --------------------

  async ping(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`)
      return response.ok
    } catch {
      return false
    }
  }

  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/api/tags`)
    if (!response.ok) {
      throw new Error(`Ollama listModels failed: ${response.status} ${response.statusText}`)
    }
    const data = (await response.json()) as OllamaTagsResponse
    return data.models.map((m) => m.name)
  }

  async *stream(
    messages: ModelMessage[],
    model: string,
    tools?: OllamaToolDefinition[],
    signal?: AbortSignal
  ): AsyncGenerator<StreamChunk> {
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: true, ...(tools != null ? { tools } : {}) }),
        signal
      })
    } catch (err) {
      throw new Error(
        `Ollama stream request failed: ${err instanceof Error ? err.message : String(err)}`
      )
    }

    if (!response.ok) {
      throw new Error(`Ollama stream failed: ${response.status} ${response.statusText}`)
    }

    if (!response.body) {
      throw new Error('Ollama stream returned no body')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    try {
      while (true) {
        const { value, done: readerDone } = await reader.read()
        if (readerDone) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        // Keep the last (potentially incomplete) line in the buffer
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed) continue

          let parsed: OllamaStreamLine
          try {
            parsed = JSON.parse(trimmed) as OllamaStreamLine
          } catch {
            throw new Error(`Ollama returned invalid JSON: ${trimmed}`)
          }

          yield toStreamChunk(parsed)

          if (parsed.done) return
        }
      }

      // Flush any remaining buffer content
      if (buffer.trim()) {
        let parsed: OllamaStreamLine
        try {
          parsed = JSON.parse(buffer.trim()) as OllamaStreamLine
        } catch {
          throw new Error(`Ollama returned invalid JSON: ${buffer.trim()}`)
        }
        yield toStreamChunk(parsed)
      }
    } finally {
      reader.releaseLock()
    }
  }
}

function toStreamChunk(parsed: OllamaStreamLine): StreamChunk {
  const toolCalls: OllamaToolCall[] | undefined = parsed.message?.tool_calls?.map((call) => ({
    name: call.function.name,
    arguments: call.function.arguments
  }))

  return {
    token: parsed.message?.content ?? '',
    done: parsed.done,
    inputTokens: parsed.prompt_eval_count,
    outputTokens: parsed.eval_count,
    ...(toolCalls != null && toolCalls.length > 0 ? { toolCalls } : {})
  }
}

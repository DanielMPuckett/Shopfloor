import { Agent } from 'undici'
import type { Provider, RunContext, AgentMessage, McpTool, McpToolInputSchema, McpToolResult } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import type { ModelMessage, OllamaToolCall, StreamChunk } from './types'
import { supportsVision } from './vision'
import { supportsToolCalling } from './tool-calling'
import { buildOcrFallbackText } from '../ocr/extract-text'
import { createFileTools } from '../mcp/file-tools'
import { agentRules } from './prompt'

interface OllamaTagsResponse {
  models: Array<{ name: string }>
}

interface OllamaStreamLine {
  message?: {
    content: string
    tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> } }>
  }
  /** In place of all the rest, when Ollama gives up in the middle of an answer. */
  error?: string
  done: boolean
  done_reason?: string
  prompt_eval_count?: number
  eval_count?: number
}

interface OllamaToolDefinition {
  type: 'function'
  function: { name: string; description: string; parameters: McpToolInputSchema }
}

function buildToolDefinitions(tools: Map<string, McpTool>): OllamaToolDefinition[] {
  return Array.from(tools.values()).map(({ name, description, inputSchema }) => ({
    type: 'function',
    function: {
      name,
      description: description ?? `Shopfloor-attached MCP tool: ${name}`,
      parameters: inputSchema ?? { type: 'object', properties: {} }
    }
  }))
}

/** Ollama's memory for a conversation, which is small by default and holds the task, the files read and the answers. */
function contextFull(modelId: string, cause?: unknown): ProviderError {
  return new ProviderError(
    `The model "${modelId}" ran out of context, so it could not finish the task`,
    'ollama',
    'In the Ollama app, open Settings and raise the context length to 32k or more, then run the task again. A smaller task also helps',
    cause
  )
}

/** Stops a model that keeps calling tools without ever finishing. */
const MAX_TURNS = 100

/** How often in a row a model may write something that Ollama can't read, such as a tool call with broken JSON. */
const MAX_UNREADABLE = 3

/** Ollama gave up in the middle of an answer. It says so in the answer itself, after it began well. */
class UnreadableAnswer extends Error {}

/**
 * fetch gives up after five minutes without a word. On a computer without a
 * graphics card, a model can read and think for longer. The person can stop it.
 */
const patient = new Agent({ headersTimeout: 0, bodyTimeout: 0 })

/** What Ollama says when a model wrote a tool call it can't use, also before anything else of the answer. */
const BAD_CALL = /^tool '.*' not found|invalid character|unexpected end of JSON|pars(e|ing).*tool/i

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

    const hasAttachedTools = (step.mcp_servers?.length ?? 0) > 0 || (context.mcpTools?.size ?? 0) > 0
    const wantsTools = hasAttachedTools || context.canEdit === true
    const canUseTools = wantsTools && (await this.supportsTools(modelId))
    if (hasAttachedTools && !canUseTools) {
      throw new ProviderError(
        `Model "${step.model}" does not support tool calling, but this step has tools attached`,
        'ollama',
        'Attach tools only to a tool-calling-capable model (e.g. qwen3, llama3.1), or remove the tools from this step'
      )
    }

    const images = context.images ?? []
    const attachImages = images.length > 0 && supportsVision(step.model)

    const inputText = context.inputText != null ? `\n\n${context.inputText}` : ''
    let userContent = `Task: ${context.taskTitle}\n${context.taskDescription}${inputText}\n\nExecute step: ${step.name}`
    // Non-vision models can't see attached images directly — OCR gives them
    // some signal instead of the image being silently dropped. An image that
    // can't be read doesn't stop the step, but the person is told.
    if (images.length > 0 && !attachImages) {
      const { text, problems } = await buildOcrFallbackText(images)
      userContent = `${userContent}\n\n${text}`
      for (const content of problems) yield { type: 'error', content, timestamp: Date.now() }
    }

    const tools = new Map<string, McpTool>()
    if (canUseTools) {
      if (context.canEdit === true) {
        for (const tool of createFileTools(context.worktreePath)) tools.set(tool.name, tool)
      }
      if (hasAttachedTools) for (const [name, tool] of context.mcpTools ?? []) tools.set(name, tool)
    } else if (context.canEdit === true) {
      yield {
        type: 'error',
        content: `The model "${modelId}" can't use tools, so it can only answer in text and can't change files. Choose a model that Ollama lists under "tools", such as qwen3.`,
        timestamp: Date.now()
      }
    }

    const messages: ModelMessage[] = [
      {
        role: 'system',
        content: [step.system_prompt, context.canEdit === true && canUseTools ? agentRules(step) : undefined]
          .filter((part) => part != null)
          .join('\n\n')
      },
      {
        role: 'user',
        content: userContent,
        ...(attachImages ? { images: images.map((img) => img.base64Data) } : {})
      }
    ]

    const toolDefinitions = tools.size > 0 ? buildToolDefinitions(tools) : undefined
    const used = { inputTokens: 0, outputTokens: 0 }
    let toolsUsed = false
    let askedAgain = false
    let unreadable = 0

    try {
      // Each round sends the whole conversation, with the results of the tools
      // the model called last time, until it answers without calling any.
      for (let turn = 0; ; turn++) {
        if (turn === MAX_TURNS) {
          throw new ProviderError(
            `The model "${modelId}" was still calling tools after ${MAX_TURNS} rounds, so it was stopped`,
            'ollama',
            'Split the task into smaller ones, or use a larger model'
          )
        }

        let answer = ''
        let cutOff = false
        const calls: OllamaToolCall[] = []
        try {
          for await (const chunk of this.stream(messages, modelId, toolDefinitions, context.signal)) {
            answer += chunk.token
            cutOff ||= chunk.cutOff === true
            calls.push(...(chunk.toolCalls ?? []))
            const reportsUsage = chunk.inputTokens != null || chunk.outputTokens != null
            used.inputTokens += chunk.inputTokens ?? 0
            used.outputTokens += chunk.outputTokens ?? 0
            if (chunk.token === '' && !reportsUsage) continue
            yield {
              type: 'token',
              content: chunk.token,
              timestamp: Date.now(),
              ...(reportsUsage ? used : {})
            }
          }
        } catch (err) {
          if (!(err instanceof UnreadableAnswer) || unreadable === MAX_UNREADABLE) throw err
          unreadable++
          messages.push(
            ...(answer.trim() !== '' ? [{ role: 'assistant' as const, content: answer }] : []),
            { role: 'user', content: `Your answer could not be read: ${err.message}\nIf you called a tool, call it again, with its arguments as valid JSON.${tools.size > 0 ? ` Your tools: ${[...tools.keys()].join(', ')}.` : ''}` }
          )
          continue
        }
        unreadable = 0
        if (cutOff) throw contextFull(modelId)
        if (calls.length === 0) {
          // A model may end without a word once its tools did the work, but
          // one that never did anything must not look finished.
          if (!toolsUsed && answer.trim() === '') {
            if (!askedAgain) {
              // A small model sometimes stops after thinking, before it says or does anything.
              askedAgain = true
              messages.push({ role: 'user', content: 'You gave no answer. Do the task now.' })
              continue
            }
            if (context.endWith == null) {
              throw new ProviderError(
                `The model "${modelId}" gave an empty answer and did no work`,
                'ollama',
                'Run the task again, or choose a larger model'
              )
            }
          }
          if (context.endWith == null) return
          messages.push({ role: 'assistant', content: answer }, { role: 'user', content: context.endWith.question })
          let data = ''
          for await (const chunk of this.stream(messages, modelId, undefined, context.signal, context.endWith.schema)) {
            data += chunk.token
            if (chunk.cutOff === true) throw contextFull(modelId)
            used.inputTokens += chunk.inputTokens ?? 0
            used.outputTokens += chunk.outputTokens ?? 0
          }
          yield { type: 'token', content: `\n\n\`\`\`json\n${data.trim()}\n\`\`\``, timestamp: Date.now(), ...used }
          return
        }
        toolsUsed = true

        messages.push({ role: 'assistant', content: answer, tool_calls: calls.map((call) => ({ function: call })) })
        for (const call of calls) {
          context.signal?.throwIfAborted()
          const id = crypto.randomUUID()
          yield {
            type: 'tool-call',
            content: JSON.stringify({ id, name: call.name, args: call.arguments }),
            timestamp: Date.now()
          }
          const result = await callTool(tools, call)
          yield {
            type: 'tool-result',
            content: JSON.stringify({ id, name: call.name, content: result.content }),
            timestamp: Date.now(),
            ...(result.images != null ? { images: result.images } : {})
          }
          messages.push({ role: 'tool', tool_name: call.name, content: result.content })
        }
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err
      const cause = err instanceof Error ? err.message : String(err)
      if (/exceed.*context/i.test(cause)) throw contextFull(modelId, err)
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

  /** Asks Ollama what the model can do. Older versions don't say, so known models are listed too. */
  private async supportsTools(model: string): Promise<boolean> {
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}/api/show`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model })
      })
    } catch {
      return true // Ollama isn't running: the chat request that follows says so.
    }
    if (!response.ok) return true // The same for a model that isn't installed.
    const { capabilities } = (await response.json()) as { capabilities?: unknown }
    return Array.isArray(capabilities) ? capabilities.includes('tools') : supportsToolCalling(model)
  }

  async *stream(
    messages: ModelMessage[],
    model: string,
    tools?: OllamaToolDefinition[],
    signal?: AbortSignal,
    /** A JSON Schema the answer must follow. The model then answers at once: its work is done by now. */
    format?: Record<string, unknown>
  ): AsyncGenerator<StreamChunk> {
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // When its context is full, Ollama drops the oldest messages without a
        // word, the task first. These two make it say so instead.
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          truncate: false,
          shift: false,
          ...(tools != null ? { tools } : {}),
          ...(format != null ? { format, think: false } : {})
        }),
        signal,
        dispatcher: patient
      } as RequestInit)
    } catch (err) {
      throw new Error(
        `Ollama stream request failed: ${err instanceof Error ? err.message : String(err)}`
      )
    }

    if (!response.ok) {
      const reason = await response.text().catch(() => '')
      const said = errorIn(reason)
      if (BAD_CALL.test(said)) throw new UnreadableAnswer(said)
      throw new Error(`Ollama stream failed: ${response.status} ${response.statusText} ${reason}`.trim())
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

          if (parsed.error != null) throw streamError(parsed.error)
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
        if (parsed.error != null) throw streamError(parsed.error)
        yield toStreamChunk(parsed)
      }
    } finally {
      reader.releaseLock()
    }
  }
}

function errorIn(text: string): string {
  try {
    const { error } = JSON.parse(text) as { error?: unknown }
    return typeof error === 'string' ? error : ''
  } catch {
    return ''
  }
}

const streamError = (reason: string): Error => (/exceed.*context/i.test(reason) ? new Error(reason) : new UnreadableAnswer(reason))

async function callTool(tools: Map<string, McpTool>, call: OllamaToolCall): Promise<McpToolResult> {
  const tool = tools.get(call.name)
  if (tool == null) {
    return { content: `Error: there is no tool named "${call.name}". Available: ${[...tools.keys()].join(', ')}.` }
  }
  try {
    return await tool.call(call.arguments ?? {})
  } catch (err) {
    return { content: `Error: ${err instanceof Error ? err.message : String(err)}` }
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
    ...(parsed.done_reason === 'length' ? { cutOff: true } : {}),
    inputTokens: parsed.prompt_eval_count,
    outputTokens: parsed.eval_count,
    ...(toolCalls != null && toolCalls.length > 0 ? { toolCalls } : {})
  }
}

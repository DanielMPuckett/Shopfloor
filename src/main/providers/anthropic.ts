import type { SDKUserMessage, McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import type { Provider, RunContext, RunContextImage, AgentMessage, McpTool } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { saveCredential, loadCredential, clearCredential } from './keychain'
import { supportsVision } from './vision'
import { buildOcrFallbackText } from '../ocr/extract-text'

// The Agent SDK is ESM-only and this main-process bundle is CommonJS, so it is
// loaded with a dynamic import() where it is used. A static import becomes a
// require(), which Electron's Node refuses, and the app fails to launch.

// ---------------------------------------------------------------------------
// MCP tool wiring — wraps the pipeline's attached `McpTool` registry (shared
// with the generic runToolLoop path other providers use) as the Claude Agent
// SDK's own native in-process MCP server, so Claude calls tools through the
// SDK's own tool-calling loop rather than a second, parallel implementation.
//
// Known limitation: registered McpTool entries carry no argument schema (the
// registry predates per-tool schemas; see mcp/tool-loop.ts), so each tool is
// declared to the SDK with an empty input shape. Zod strips any arguments
// outside a declared shape by default, so this path is only safe today for
// tools that take no required arguments. Tools needing real arguments should
// use the generic (non-Anthropic) tool-call loop until schemas are modeled.
// ---------------------------------------------------------------------------

async function buildMcpServer(mcpTools: Map<string, McpTool>): Promise<McpSdkServerConfigWithInstance> {
  const { tool, createSdkMcpServer } = await import('@anthropic-ai/claude-agent-sdk')
  const tools = Array.from(mcpTools.values()).map((mcpTool) =>
    tool(mcpTool.name, `Shopfloor-attached MCP tool: ${mcpTool.name}`, {}, async () => {
      const result = await mcpTool.call({})
      return {
        content: [
          { type: 'text' as const, text: result.content },
          ...(result.images ?? []).map((img) => {
            const commaIndex = img.dataUrl.indexOf(',')
            const base64Data = commaIndex === -1 ? img.dataUrl : img.dataUrl.slice(commaIndex + 1)
            return { type: 'image' as const, data: base64Data, mimeType: 'image/png' }
          })
        ]
      }
    })
  )

  return createSdkMcpServer({ name: 'shopfloor', version: '1.0.0', tools })
}

interface ExtractedToolResult {
  text: string
  images: Array<{ name: string; dataUrl: string }>
}

// A tool_result block's content is either a plain string or an array of
// content blocks (text/image/...). Normalizes either into the shared
// transcript's {content: string, images?} shape.
function extractToolResultContent(content: unknown): ExtractedToolResult {
  if (typeof content === 'string') return { text: content, images: [] }
  if (!Array.isArray(content)) return { text: '', images: [] }

  const textParts: string[] = []
  const images: Array<{ name: string; dataUrl: string }> = []

  for (const block of content as Array<Record<string, unknown>>) {
    if (block['type'] === 'text' && typeof block['text'] === 'string') {
      textParts.push(block['text'])
    } else if (block['type'] === 'image' && typeof block['data'] === 'string') {
      const mimeType = typeof block['mimeType'] === 'string' ? block['mimeType'] : 'image/png'
      images.push({ name: `image-${images.length}.png`, dataUrl: `data:${mimeType};base64,${block['data']}` })
    }
  }

  return { text: textParts.join(''), images }
}

// ---------------------------------------------------------------------------
// Multimodal prompt construction — used only when the selected model is
// vision-capable and the task has attached images.
// ---------------------------------------------------------------------------

async function* buildMultimodalPrompt(
  text: string,
  images: RunContextImage[]
): AsyncIterable<SDKUserMessage> {
  yield {
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [
        { type: 'text', text },
        ...images.map((img) => ({
          type: 'image' as const,
          source: { type: 'base64' as const, media_type: img.mediaType, data: img.base64Data }
        }))
      ]
    }
  } as SDKUserMessage
}

// ---------------------------------------------------------------------------
// Known models
// ---------------------------------------------------------------------------

export const ANTHROPIC_MODELS: Record<string, string> = {
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-sonnet-4-6': 'Claude Sonnet 4.6',
  'claude-haiku-4-6': 'Claude Haiku 4.6'
}

// ---------------------------------------------------------------------------
// Credential helpers (re-exported so IPC handlers can call them)
//
// The API key is a fallback auth path only — when none is configured, the
// Claude Agent SDK's bundled CLI falls back to its own already-authenticated
// session (a developer subscription login via `claude /login`), per the
// grill-notes decision to prefer subscription OAuth with API-key fallback.
// ---------------------------------------------------------------------------

export const ANTHROPIC_KEY_NAME = 'shopfloor.anthropic.api_key'

export function saveAnthropicApiKey(apiKey: string): void {
  saveCredential(ANTHROPIC_KEY_NAME, apiKey)
}

export function loadAnthropicApiKey(): string | null {
  return loadCredential(ANTHROPIC_KEY_NAME)
}

export function clearAnthropicApiKey(): void {
  clearCredential(ANTHROPIC_KEY_NAME)
}

function resolveApiKey(): string | null {
  return loadAnthropicApiKey() ?? process.env['ANTHROPIC_API_KEY'] ?? null
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export class AnthropicProvider implements Provider {
  readonly name = 'anthropic'

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const modelId = step.model.startsWith('anthropic/')
      ? step.model.slice('anthropic/'.length)
      : step.model

    const inputText = context.inputText != null ? `\n\n${context.inputText}` : ''
    const basePromptText = `Task: ${context.taskTitle}\n${context.taskDescription}${inputText}\n\nExecute step: ${step.name}`

    const images = context.images ?? []
    const modelHasVision = supportsVision(step.model)

    // Non-vision models can't see attached images directly — OCR gives them
    // some signal instead of the image being silently dropped. OCR failure
    // (e.g. no network on first use, before the language model is cached) is
    // not fatal: the step proceeds exactly as it did before this fallback
    // existed, with the image dropped.
    let promptText = basePromptText
    if (images.length > 0 && !modelHasVision) {
      try {
        const ocrText = await buildOcrFallbackText(images)
        promptText = `${basePromptText}\n\n${ocrText}`
      } catch {
        // fall through with basePromptText unchanged
      }
    }

    const prompt: string | AsyncIterable<SDKUserMessage> =
      images.length > 0 && modelHasVision
        ? buildMultimodalPrompt(promptText, images)
        : promptText

    const attachedTools =
      step.mcp_servers != null && step.mcp_servers.length > 0 && context.mcpTools != null && context.mcpTools.size > 0
        ? context.mcpTools
        : null

    // tool_result blocks only carry the originating tool_use's id, not its
    // name — tracked here so the shared transcript's tool-result message can
    // still include the tool name, consistent with the generic loop's shape.
    const toolCallNamesById = new Map<string, string>()

    const abortController = new AbortController()
    const abort = (): void => abortController.abort()
    if (context.signal?.aborted === true) abort()
    else context.signal?.addEventListener('abort', abort, { once: true })

    try {
      const apiKey = resolveApiKey()
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const stream = query({
        prompt,
        options: {
          abortController,
          model: modelId,
          systemPrompt: step.system_prompt ?? 'You are a skilled software engineer.',
          cwd: context.worktreePath,
          ...(attachedTools != null ? { mcpServers: { shopfloor: await buildMcpServer(attachedTools) } } : {}),
          // Omitted when no key is configured — the bundled CLI then uses
          // its own subscription OAuth session instead of an API key.
          ...(apiKey != null ? { env: { ANTHROPIC_API_KEY: apiKey } } : {})
        }
      })

      for await (const event of stream) {
        if (event.type === 'assistant') {
          for (const block of event.message.content) {
            if (block.type === 'text') {
              yield { type: 'token', content: block.text, timestamp: Date.now() }
            } else if (block.type === 'tool_use') {
              toolCallNamesById.set(block.id, block.name)
              yield {
                type: 'tool-call',
                content: JSON.stringify({ id: block.id, name: block.name, args: block.input }),
                timestamp: Date.now()
              }
            }
          }
        } else if (event.type === 'user') {
          const content = event.message.content
          if (!Array.isArray(content)) continue
          for (const block of content) {
            if (block.type !== 'tool_result') continue
            const name = toolCallNamesById.get(block.tool_use_id) ?? 'unknown'
            const { text, images: resultImages } = extractToolResultContent(block.content)
            yield {
              type: 'tool-result',
              content: JSON.stringify({ id: block.tool_use_id, name, content: text }),
              timestamp: Date.now(),
              ...(resultImages.length > 0 ? { images: resultImages } : {})
            }
          }
        } else if (event.type === 'result') {
          if (event.subtype !== 'success') {
            throw new ProviderError(
              `Claude Agent SDK run did not complete successfully: ${event.subtype}`,
              'anthropic',
              'Check the Claude CLI session (subscription login or ANTHROPIC_API_KEY) and retry'
            )
          }
          // The final `result` event carries the turn's total usage (main-loop
          // only — see NonNullableUsage in the SDK's types). No earlier event
          // on this stream carries it, so it's reported here as its own
          // (empty-content) token message, consistent with runner.ts's
          // executeStep taking the last non-null inputTokens/outputTokens seen
          // across the whole stream. Guarded on `usage` actually being present
          // — never fabricate a number the SDK didn't report.
          if (event.usage != null) {
            yield {
              type: 'token',
              content: '',
              timestamp: Date.now(),
              inputTokens: event.usage.input_tokens,
              outputTokens: event.usage.output_tokens
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err
      const message = String(err)
      const isAuthError = /auth|login|unauthorized|401/i.test(message)
      throw new ProviderError(
        isAuthError ? 'Not authenticated with Anthropic' : `Claude Agent SDK error: ${message}`,
        'anthropic',
        isAuthError
          ? 'Run `claude /login` for subscription access, or add an API key in Settings → Providers → Anthropic'
          : 'Check your network connection and Anthropic status',
        err
      )
    } finally {
      context.signal?.removeEventListener('abort', abort)
    }
  }

  // Cheap, local, no-network check — this runs on the registry's periodic
  // background poll (every 30s for the lifetime of the app), so it must never
  // place a real call against a billed API. It only reports whether a
  // credential is configured, not whether that credential is actually valid.
  async ping(): Promise<boolean> {
    return resolveApiKey() != null
  }

  // Real connectivity check — places one minimal, real call against the
  // Claude Agent SDK (API key or ambient CLI session, whichever resolves) to
  // confirm auth actually works. Only call this from an explicit,
  // user-triggered action (e.g. a "Test connection" button), never from the
  // automatic polling sweep.
  async testConnection(): Promise<boolean> {
    try {
      const apiKey = resolveApiKey()
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const stream = query({
        prompt: 'ping',
        options: {
          model: 'claude-haiku-5-5',
          maxTurns: 1,
          ...(apiKey != null ? { env: { ANTHROPIC_API_KEY: apiKey } } : {})
        }
      })
      for await (const event of stream) {
        if (event.type === 'result') return event.subtype === 'success'
      }
      return false
    } catch {
      return false
    }
  }

  listModels(): string[] {
    return Object.keys(ANTHROPIC_MODELS).map((id) => `anthropic/${id}`)
  }
}

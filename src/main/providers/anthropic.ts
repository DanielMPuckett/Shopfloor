import { spawn } from 'child_process'
import { homedir } from 'os'
import { isAbsolute } from 'path'
import { z } from 'zod'
import type { Options, SDKUserMessage, McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import type {
  Provider,
  RunContext,
  RunContextImage,
  AgentMessage,
  McpTool,
  McpToolInputSchema
} from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { ClaudeSignIn } from '../../shared/ipc-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { readProvidersConfig } from './global-config'
import { saveCredential, loadCredential, clearCredential } from './keychain'
import { supportsVision } from './vision'
import { buildOcrFallbackText } from '../ocr/extract-text'
import { resolveInside } from '../worktree/confine'
import { agentRules } from './prompt'
import { resolveAttachedMcpServers } from './mcp-config-files'

// The Agent SDK is ESM-only and this main-process bundle is CommonJS, so it is
// loaded with a dynamic import() where it is used. A static import becomes a
// require(), which Electron's Node refuses, and the app fails to launch.

// ---------------------------------------------------------------------------
// MCP tool wiring: the step's attached tools become an in-process MCP server,
// so Claude calls them through its own loop.
// ---------------------------------------------------------------------------

const MCP_SERVER_NAME = 'shopfloor'

async function buildMcpServer(mcpTools: Map<string, McpTool>): Promise<McpSdkServerConfigWithInstance> {
  const { tool, createSdkMcpServer } = await import('@anthropic-ai/claude-agent-sdk')
  const tools = Array.from(mcpTools.values()).map((mcpTool) =>
    tool(
      mcpTool.name,
      mcpTool.description ?? `Shopfloor-attached MCP tool: ${mcpTool.name}`,
      inputShape(mcpTool.inputSchema),
      async (args) => {
        const result = await mcpTool.call(args)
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
      }
    )
  )

  return createSdkMcpServer({ name: MCP_SERVER_NAME, version: '1.0.0', tools })
}

/** The SDK takes a Zod shape, and drops every argument the shape doesn't name. */
function inputShape(schema: McpToolInputSchema | undefined): Record<string, z.ZodType> {
  if (schema == null) return {}
  const parsed = z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0])
  return parsed instanceof z.ZodObject ? (parsed.shape) : {}
}

// ---------------------------------------------------------------------------
// What Claude may do without asking, since nobody is there to ask.
// ---------------------------------------------------------------------------

const READING_TOOLS = ['Read', 'Glob', 'Grep']
const FILE_CHANGING_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']

/** For the callers that want a text answer: no tools, and no asking for them. */
const TEXT_ONLY_OPTIONS: Options = { tools: [], permissionMode: 'dontAsk' }

/**
 * Lets an agent step work in `worktreePath`, the run's own copy, and nowhere
 * else:
 * - File edits inside the copy are approved by `acceptEdits`. The hook refuses
 *   any other edit, even one the person's own Claude settings would allow.
 * - Commands run in Claude Code's sandbox, where the operating system stops
 *   them from writing outside the copy and from using the network. Where there
 *   is no sandbox (Windows, or Linux without bubblewrap), Claude Code still
 *   allows the few simple ones it can see stay inside the copy or only read,
 *   and `canUseTool` refuses the rest.
 * - Everything else that would need a person's approval is refused too. The
 *   refusal tells Claude why, so it can go on another way.
 *
 * For a step in the Isolated run space it has only file tools, which also read
 * nothing outside the copy, and a tool of Shopfloor's for commands.
 */
function agentOptions(worktreePath: string, runSpace: boolean): Options {
  return {
    ...(runSpace ? { tools: [...READING_TOOLS, ...FILE_CHANGING_TOOLS] } : {}),
    permissionMode: 'acceptEdits',
    sandbox: {
      enabled: true,
      autoAllowBashIfSandboxed: true,
      // Otherwise Claude may ask to repeat a failed command without the sandbox.
      allowUnsandboxedCommands: false,
      failIfUnavailable: false
    },
    canUseTool: async (toolName) => ({
      behavior: 'deny',
      message:
        toolName === 'Bash' || toolName === 'PowerShell'
          ? 'This command was not run: on this computer, or for this command, it cannot be limited to your copy of the project. Change files with your file tools, and leave commands to the later steps of the pipeline.'
          : `${toolName} needs a person's approval, and nobody can answer during this run. Go on without it.`
    }),
    hooks: {
      PreToolUse: [
        {
          matcher: [...FILE_CHANGING_TOOLS, ...(runSpace ? READING_TOOLS : [])].join('|'),
          hooks: [
            async (input) => {
              if (input.hook_event_name !== 'PreToolUse') return {}
              const { file_path, notebook_path, path: folder, pattern } = (input.tool_input ?? {}) as Record<string, unknown>
              const reads = READING_TOOLS.includes(input.tool_name)
              const path = file_path ?? notebook_path ?? (reads ? (folder ?? '.') : undefined)
              const inside = (target: unknown): boolean => typeof target === 'string' && resolveInside(worktreePath, target) != null
              // Glob takes a path in its pattern too
              const leaves = input.tool_name === 'Glob' && typeof pattern === 'string' && (isAbsolute(pattern) || /^~|(^|[\\/{,])\.\.([\\/},]|$)/.test(pattern))
              if (inside(path) && !leaves) return {}
              return {
                hookSpecificOutput: {
                  hookEventName: 'PreToolUse',
                  permissionDecision: 'deny',
                  permissionDecisionReason: `You can only ${reads ? 'read' : 'change'} files in your copy of the project, ${worktreePath}.`
                }
              }
            }
          ]
        }
      ]
    }
  }
}

/**
 * Starts the Claude Code program that comes with the SDK. In the installed app
 * the SDK looks for it inside app.asar, an archive the operating system can't
 * run programs from; electron-builder puts a copy next to it (`asarUnpack` in
 * package.json).
 */
export function unpackedPath(path: string): string {
  return path.replace(/([\\/])app\.asar(?=[\\/])/, '$1app.asar.unpacked')
}

const PROCESS_OPTIONS: Options = {
  // Not on the command line, where the computer's other users could read them.
  settingsDelivery: 'initialize',
  spawnClaudeCodeProcess: ({ command, args, cwd, env, signal }) =>
    spawn(unpackedPath(command), args, { cwd, env, signal, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
}

/** What the person chose in Settings, or else what is there. */
export async function claudeSignIn(): Promise<ClaudeSignIn> {
  return readProvidersConfig().anthropic?.sign_in ?? ((await resolveApiKey()) != null ? 'api_key' : 'subscription')
}

/** `env` replaces the whole environment, so the computer's own has to be in it. */
async function credentialOptions(): Promise<Options> {
  if ((await claudeSignIn()) === 'api_key') {
    const apiKey = await resolveApiKey()
    if (apiKey == null) {
      throw new ProviderError(
        'Claude is set to use an API key, but none is saved',
        'anthropic',
        'Add a key in Settings → Providers → Claude, or choose your Claude subscription there'
      )
    }
    return { env: { ...process.env, ANTHROPIC_API_KEY: apiKey } }
  }
  // Claude Code uses its own sign-in, but prefers a key when there is one.
  if (process.env['ANTHROPIC_API_KEY'] == null) return {}
  const { ANTHROPIC_API_KEY: _unused, ...env } = process.env
  return { env }
}

/**
 * Whether Claude Code has a sign-in on this computer. Starts it without asking
 * the model anything, so it costs nothing and can't tell whether the sign-in
 * still works. The person's own hooks and tool servers aren't started.
 */
async function isSignedIn(): Promise<boolean> {
  const { query } = await import('@anthropic-ai/claude-agent-sdk')
  const abortController = new AbortController()
  const timeout = setTimeout(() => abortController.abort(), 20_000)
  let endInput = (): void => undefined
  const noInput = new Promise<void>((resolve) => (endInput = resolve))
  const session = query({
    prompt: (async function* (): AsyncGenerator<SDKUserMessage> {
      await noInput
    })(),
    options: {
      ...PROCESS_OPTIONS,
      ...(await credentialOptions()),
      ...TEXT_ONLY_OPTIONS,
      abortController,
      cwd: homedir(),
      settingSources: ['user'],
      settings: { disableAllHooks: true },
      strictMcpConfig: true,
      persistSession: false
    }
  })
  try {
    const { apiProvider, tokenSource, apiKeySource } = await session.accountInfo()
    // Other services, such as Bedrock, have their own ways to sign in.
    if (apiProvider != null && apiProvider !== 'firstParty') return true
    return tokenSource !== 'none' || (apiKeySource != null && apiKeySource !== 'none')
  } finally {
    clearTimeout(timeout)
    endInput()
    session.close()
  }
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
// Without an API key, Claude Code uses its own sign-in, such as with a Claude
// subscription. Anthropic doesn't let other apps offer that sign-in themselves,
// so the person signs in with `claude auth login`, and Shopfloor never sees it.
// ---------------------------------------------------------------------------

export const ANTHROPIC_KEY_NAME = 'shopfloor.anthropic.api_key'

export function saveAnthropicApiKey(apiKey: string): Promise<void> {
  return saveCredential(ANTHROPIC_KEY_NAME, apiKey)
}

export function loadAnthropicApiKey(): Promise<string | null> {
  return loadCredential(ANTHROPIC_KEY_NAME)
}

export function clearAnthropicApiKey(): void {
  clearCredential(ANTHROPIC_KEY_NAME)
}

async function resolveApiKey(): Promise<string | null> {
  return (await loadAnthropicApiKey()) ?? process.env['ANTHROPIC_API_KEY'] ?? null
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
    // some signal instead of the image being silently dropped. An image that
    // can't be read doesn't stop the step, but the person is told.
    let promptText = basePromptText
    if (images.length > 0 && !modelHasVision) {
      const { text, problems } = await buildOcrFallbackText(images)
      promptText = `${basePromptText}\n\n${text}`
      for (const content of problems) yield { type: 'error', content, timestamp: Date.now() }
    }

    const prompt: string | AsyncIterable<SDKUserMessage> =
      images.length > 0 && modelHasVision
        ? buildMultimodalPrompt(promptText, images)
        : promptText

    const attachedTools =
      context.mcpTools != null && context.mcpTools.size > 0
        ? context.mcpTools
        : null

    const ownServers = resolveAttachedMcpServers(step.mcp_servers, context.mcpServerDefinitions)

    // tool_result blocks only carry the originating tool_use's id, not its
    // name — tracked here so the shared transcript's tool-result message can
    // still include the tool name, consistent with the generic loop's shape.
    const toolCallNamesById = new Map<string, string>()

    const role = step.system_prompt ?? 'You are a skilled software engineer.'
    const abortController = new AbortController()
    const abort = (): void => abortController.abort()
    if (context.signal?.aborted === true) abort()
    else context.signal?.addEventListener('abort', abort, { once: true })

    try {
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const stream = query({
        prompt,
        options: {
          ...PROCESS_OPTIONS,
          ...(await credentialOptions()),
          ...(context.canEdit === true ? agentOptions(context.worktreePath, step.run_space === true) : TEXT_ONLY_OPTIONS),
          abortController,
          model: modelId,
          systemPrompt: context.canEdit === true ? `${role}\n\n${agentRules(step)}` : role,
          cwd: context.worktreePath,
          ...(attachedTools != null || Object.keys(ownServers).length > 0
            ? {
                mcpServers: {
                  ...ownServers,
                  ...(attachedTools != null ? { [MCP_SERVER_NAME]: await buildMcpServer(attachedTools) } : {})
                },
                // The step's author attached these, which is the approval.
                allowedTools: [
                  ...Object.keys(ownServers).map((name) => `mcp__${name}`),
                  ...[...(attachedTools?.keys() ?? [])].map((name) => `mcp__${MCP_SERVER_NAME}__${name}`)
                ]
              }
            : {})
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
          // A rejected key or a failed request also ends as a "success", with
          // `is_error` set and the reason as the result.
          if (event.subtype !== 'success' || event.is_error) {
            const reason = event.subtype === 'success' ? event.result : [event.subtype, ...(event.errors ?? [])].join(': ')
            throw new ProviderError(
              `Claude Agent SDK run did not complete successfully: ${reason}`,
              'anthropic',
              'Check your sign-in in Settings → Providers → Claude, and try again'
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
          ? 'Run `claude auth login` in a terminal to use your Claude subscription, or add an API key in Settings → Providers → Claude'
          : 'Check your network connection and Anthropic status',
        err
      )
    } finally {
      context.signal?.removeEventListener('abort', abort)
    }
  }

  private signedInUntil = 0

  // Runs every 30s for as long as the app is open, so it must never ask the
  // model anything. It reports whether there is a key or a sign-in, not whether
  // Anthropic accepts it. A sign-in that was found is looked up again after a while.
  async ping(): Promise<boolean> {
    if ((await claudeSignIn()) === 'api_key') return (await resolveApiKey()) != null
    if (Date.now() < this.signedInUntil) return true
    const signedIn = await isSignedIn()
    this.signedInUntil = signedIn ? Date.now() + 5 * 60_000 : 0
    return signedIn
  }

  // Real connectivity check — places one minimal, real call against the
  // Claude Agent SDK, with the key or the sign-in that runs would use, to
  // confirm auth actually works. Only call this from an explicit,
  // user-triggered action (e.g. a "Test connection" button), never from the
  // automatic polling sweep.
  async testConnection(): Promise<boolean> {
    try {
      const { query } = await import('@anthropic-ai/claude-agent-sdk')
      const stream = query({
        prompt: 'ping',
        options: {
          ...PROCESS_OPTIONS,
          ...(await credentialOptions()),
          ...TEXT_ONLY_OPTIONS,
          model: 'claude-haiku-5-5',
          maxTurns: 1
        }
      })
      for await (const event of stream) {
        if (event.type === 'result') return event.subtype === 'success' && !event.is_error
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

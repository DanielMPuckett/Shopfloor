import { exec } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { release, tmpdir } from 'os'
import { join } from 'path'
import { createInterface } from 'readline'
import type { Provider, RunContext, AgentMessage, McpServerDefinition } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { killTree, killTreeOnAbort, spawnTree } from '../process-tree'
import { resolveAttachedMcpServers } from './mcp-config-files'
import { buildCliPrompt } from './prompt'

// One line of `grok --output-format streaming-json`. Only the fields read here
// are listed: https://github.com/xai-org/grok-build (user guide, "Headless mode")
interface GrokEvent {
  type: string
  /** `text` */
  data?: string
  /** `error` */
  message?: string
  /** `end` */
  stopReason?: string
  usage?: {
    input_tokens?: number
    cache_read_input_tokens?: number
    cache_creation_input_tokens?: number
    output_tokens?: number
  }
  /** `tool_call` and `tool_call_update` */
  toolCallId?: string
  toolName?: string
  status?: string | null
  rawInput?: Record<string, unknown>
  rawOutput?: unknown
  content?: Array<{ type?: string; path?: string; content?: { text?: string } }>
}

const INSTALL_HINT = 'Is Grok Build installed? Run: npm install -g @xai-official/grok'

export class GrokProvider implements Provider {
  readonly name = 'grok'

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    // Grok Build reads long prompts and tool servers from files. They stay out
    // of the run's copy, where they would end up in its changes.
    const files = mkdtempSync(join(tmpdir(), 'shopfloor-grok-'))
    try {
      const promptPath = join(files, 'prompt.md')
      writeFileSync(promptPath, buildCliPrompt(step, context), { mode: 0o600 })
      const servers = resolveAttachedMcpServers(step.mcp_servers, context.mcpServerDefinitions)
      const agentPath = join(files, 'agent.md')
      if (Object.keys(servers).length > 0) writeFileSync(agentPath, agentFile(servers), { mode: 0o600 })
      yield* this.run(grokArgs(step, context, { promptPath, agentPath, servers }), context)
    } finally {
      rmSync(files, { recursive: true, force: true, maxRetries: 5 })
    }
  }

  private async *run(args: string[], context: RunContext): AsyncIterable<AgentMessage> {
    const child = spawnTree('grok', args, { cwd: context.worktreePath, stdio: ['ignore', 'pipe', 'pipe'] })
    killTreeOnAbort(child, context.signal)

    let stderr = ''
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000)
    })
    const ended = new Promise<{ code: number | null; startError?: Error }>((resolve) => {
      child.once('error', (startError) => resolve({ code: null, startError }))
      child.once('close', (code) => resolve({ code }))
    })

    let failure: string | undefined
    let stopReason: string | undefined
    const toMessages = messageReader()
    try {
      if (child.stdout != null) {
        for await (const line of createInterface({ input: child.stdout })) {
          const event = parseEvent(line)
          if (event == null) continue
          if (event.type === 'error') failure = event.message ?? failure
          if (event.type === 'end') stopReason = event.stopReason
          yield* toMessages(event)
        }
      }
      const { code, startError } = await ended
      if (startError != null) {
        throw new ProviderError(`Grok Build could not be started: ${startError.message}`, 'grok', INSTALL_HINT, startError)
      }
      // Asking for something that isn't allowed ends Grok Build's turn, with exit code 0.
      const refused = /^permission required: (.*)$/m.exec(stderr)?.[1]
      if (stopReason === 'cancelled' && refused != null) {
        throw new ProviderError(
          `Grok Build stopped because it asked for something it may not do: ${refused}`,
          'grok',
          'Agents may only change files in the run\'s own copy. Where its sandbox doesn\'t work, such as on Windows, Grok Build can\'t run commands either'
        )
      }
      if (code !== 0 || stopReason !== 'end_turn') {
        const reason = failure ?? (stderr.trim() || `it stopped early (${stopReason ?? 'no reason given'})`)
        throw new ProviderError(
          `Grok Build did not finish (exit code ${code ?? 'none'}): ${reason}`,
          'grok',
          'Run "grok login" if you are signed out, and "grok update" to update Grok Build'
        )
      }
    } finally {
      // The step can end early, e.g. when a message could not be saved.
      if (child.exitCode == null && child.signalCode == null) killTree(child)
    }
  }

  async ping(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      exec('grok --version', (err) => resolve(err == null))
    })
  }

  listModels(): string[] {
    return ['grok']
  }
}

interface GrokFiles {
  promptPath: string
  agentPath: string
  servers: Record<string, McpServerDefinition>
}

export function grokArgs(
  step: InvokeModelStep,
  context: RunContext,
  { promptPath, agentPath, servers }: GrokFiles,
  sandbox = hasSandbox()
): string[] {
  const model = step.model.startsWith('grok/') ? step.model.slice('grok/'.length) : ''
  const names = Object.keys(servers)
  return [
    '--output-format',
    'streaming-json',
    '--no-auto-update',
    '--no-plan',
    ...(model !== '' ? ['--model', model] : []),
    ...permissionArgs(context.canEdit === true, names, sandbox),
    ...(names.length > 0 ? ['--agent', agentPath] : []),
    '--prompt-file',
    promptPath
  ]
}

/**
 * Whether Grok Build's own sandbox works on this computer. It has none on
 * Windows. On Linux 7.0 and newer, Grok Build 1.0.116 hangs while it starts it.
 */
export function hasSandbox(platform: NodeJS.Platform = process.platform, version = release()): boolean {
  return platform === 'darwin' || (platform === 'linux' && parseInt(version, 10) < 7)
}

function permissionArgs(canEdit: boolean, servers: string[], sandbox: boolean): string[] {
  // Without a server on this step, the ones in the person's own Grok Build
  // settings stay out of reach: they may act far outside the run's copy.
  const noServers = servers.length === 0 ? ['--deny', 'MCPTool'] : []
  if (!canEdit) {
    return ['--permission-mode', 'dontAsk', '--tools', 'read_file,grep,list_dir', ...noServers]
  }
  // Nobody is there to answer a question, and feedback would go to xAI.
  const withoutTools = ['ask_user_question', 'send_feedback']
  if (sandbox) {
    // The operating system enforces this sandbox on Grok Build and all it
    // starts: writes only in the working folder, the temporary folders and
    // Grok Build's own folder. If that can't be set up, it refuses to start.
    return [
      '--sandbox',
      'workspace',
      '--always-approve',
      '--disallowed-tools',
      withoutTools.join(','),
      ...noServers
    ]
  }
  // Without a sandbox it gets no way to run commands, and its own rules limit
  // which files it may change.
  return [
    '--permission-mode',
    'dontAsk',
    '--allow',
    'Edit(./**)',
    '--no-subagents',
    '--disallowed-tools',
    [...withoutTools, 'run_terminal_command', 'monitor'].join(','),
    ...servers.flatMap((name) => ['--allow', `MCPTool(${name}__*)`]),
    ...noServers
  ]
}

/**
 * An agent definition that only adds the attached MCP servers. A
 * `.grok/config.toml` in the run's copy would be ignored, because Grok Build
 * reads servers from one only in a folder the person has marked as trusted.
 */
export function agentFile(servers: Record<string, McpServerDefinition>): string {
  const list = Object.entries(servers).map(([name, { command, args }]) => ({
    [name]: { command, ...(args != null ? { args } : {}) }
  }))
  // The header is YAML, which JSON is a part of.
  return `---\nname: shopfloor\ndescription: Shopfloor agent step\nmcpServers: ${JSON.stringify(list)}\n---\n`
}

function parseEvent(line: string): GrokEvent | null {
  try {
    const value: unknown = JSON.parse(line)
    return value != null && typeof value === 'object' && 'type' in value ? (value as GrokEvent) : null
  } catch {
    return null
  }
}

function messageReader(): (event: GrokEvent) => Generator<AgentMessage> {
  const toolNames = new Map<string, string>()
  let inText = false

  return function* (event) {
    const timestamp = Date.now()
    const id = event.toolCallId ?? ''

    if (event.type === 'text') {
      inText = true
      yield { type: 'token', content: event.data ?? '', timestamp }
    } else if (event.type === 'usage' && inText) {
      // The end of one answer of the model. The next one starts on a new line.
      inText = false
      yield { type: 'token', content: '\n', timestamp }
    } else if (event.type === 'tool_call') {
      // Attached tools are called through one tool of Grok Build's own.
      const { tool_name: attached, tool_input: attachedInput } = event.rawInput ?? {}
      const isAttached = event.toolName === 'use_tool' && typeof attached === 'string'
      const name = isAttached ? attached : (event.toolName ?? 'tool')
      toolNames.set(id, name)
      const args = (isAttached ? attachedInput : event.rawInput) ?? {}
      yield { type: 'tool-call', content: JSON.stringify({ id, name, args }), timestamp }
    } else if (event.type === 'tool_call_update' && (event.status === 'completed' || event.status === 'failed')) {
      const content = describeResult(event)
      yield {
        type: 'tool-result',
        content: JSON.stringify({ id, name: toolNames.get(id) ?? 'tool', content }),
        timestamp
      }
    } else if (event.type === 'end' && event.usage != null) {
      const { usage } = event
      yield {
        type: 'token',
        content: '',
        timestamp,
        // Grok Build counts the input it had cached separately.
        inputTokens:
          (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
        outputTokens: usage.output_tokens ?? 0
      }
    }
  }
}

function describeResult(event: GrokEvent): string {
  const parts = (event.content ?? []).map((part) =>
    part.type === 'diff' ? `changed ${part.path ?? 'a file'}` : (part.content?.text ?? '')
  )
  const text = parts.join('\n').trim()
  const exitCode = (event.rawOutput as { exit_code?: unknown } | null | undefined)?.exit_code
  if (typeof exitCode === 'number') return `${text}\n(exit code ${exitCode})`.trim()
  return text !== '' ? text : JSON.stringify(event.rawOutput ?? null)
}

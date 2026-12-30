import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { exec } from 'child_process'
import { createInterface } from 'readline'
import type { Provider, RunContext, AgentMessage, McpServerDefinition } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { killTree, killTreeOnAbort, spawnTree } from '../process-tree'
import { toResult } from '../mcp/tool-server'
import { SHOPFLOOR_SERVER, WAIT_FOR_PERSON_S } from '../../shared/tool-servers'
import { resolveAttachedMcpServers } from './mcp-config-files'
import { buildCliPrompt } from './prompt'

// One line of `codex exec --json`. Only the fields read here are listed:
// https://developers.openai.com/codex/noninteractive
interface CodexEvent {
  type: string
  usage?: { input_tokens?: number; output_tokens?: number }
  error?: { message?: string }
  message?: string
  item?: CodexItem
}

interface CodexItem {
  id?: string
  type?: string
  text?: string
  message?: string
  command?: string
  aggregated_output?: string
  exit_code?: number | null
  changes?: Array<{ path: string; kind: string }>
  server?: string
  tool?: string
  arguments?: unknown
  result?: { content?: CallToolResult['content'] } | null
  error?: { message?: string } | null
  status?: string
}

export class CodexProvider implements Provider {
  readonly name = 'codex'

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const child = spawnTree('codex', codexArgs(step, context), {
      cwd: context.worktreePath,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    killTreeOnAbort(child, context.signal)

    let stderr = ''
    child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000)
    })
    const ended = new Promise<{ code: number | null; startError?: Error }>((resolve) => {
      child.once('error', (startError) => resolve({ code: null, startError }))
      child.once('close', (code) => resolve({ code }))
    })
    // The prompt goes in through stdin: it can be longer than a command line
    // may be, and needs no quoting there. If Codex exits before reading it,
    // the exit code below says so.
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(buildCliPrompt(step, context))

    let failure: string | undefined
    let completed = false
    try {
      if (child.stdout != null) {
        for await (const line of createInterface({ input: child.stdout })) {
          const event = parseEvent(line)
          if (event == null) continue
          if (event.type === 'turn.failed') failure = event.error?.message ?? 'the turn failed'
          else if (event.type === 'error') failure = event.message ?? failure
          else if (event.type === 'turn.completed') {
            // Codex also reports errors it recovered from, such as a lost
            // connection that it opened again.
            completed = true
            failure = undefined
          }
          yield* toMessages(event)
        }
      }
      const { code, startError } = await ended
      if (startError != null) {
        throw new ProviderError(
          `Codex could not be started: ${startError.message}`,
          'codex',
          'Is the Codex CLI installed? Run: npm install -g @openai/codex',
          startError
        )
      }
      if (code !== 0 || !completed) {
        const reason = failure ?? (stderr.trim() || 'it gave no reason')
        throw new ProviderError(
          `Codex did not finish (exit code ${code ?? 'none'}): ${reason}`,
          'codex',
          'Run "codex login" if you are signed out, and "npm install -g @openai/codex" to update Codex'
        )
      }
    } finally {
      // The step can end early, e.g. when a message could not be saved.
      if (child.exitCode == null && child.signalCode == null) killTree(child)
    }
  }

  async ping(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      exec('codex --version', (err) => resolve(err == null))
    })
  }

  listModels(): string[] {
    return ['codex']
  }
}

/**
 * For a step in the Isolated run space, which gives it a tool for commands. The
 * last ones could reach the internet, or programs on this computer.
 */
const NO_OWN_COMMANDS = [
  ...['shell_tool', 'unified_exec', 'browser_use', 'browser_use_external', 'computer_use', 'in_app_browser'].flatMap((feature) => ['-c', `features.${feature}=false`]),
  '-c',
  'web_search="disabled"'
]

function codexArgs(step: InvokeModelStep, context: RunContext): string[] {
  const model = step.model.startsWith('codex/') ? step.model.slice('codex/'.length) : ''
  const servers = resolveAttachedMcpServers(step.mcp_servers, context.mcpServerDefinitions)
  return [
    'exec',
    '--json',
    // Answers can be asked for outside a project, such as for a course.
    '--skip-git-repo-check',
    // Codex's own sandbox: with workspace-write, the operating system lets it
    // and its commands write only in the working folder and the temporary folder.
    '--sandbox',
    context.canEdit === true ? 'workspace-write' : 'read-only',
    ...(step.run_space === true ? NO_OWN_COMMANDS : []),
    ...(model !== '' ? ['--model', model] : []),
    ...mcpArgs(servers),
    '-'
  ]
}

/**
 * Attached MCP servers as config overrides. A `.codex/config.toml` in the
 * run's copy would be ignored, because Codex reads one only in a project the
 * person has marked as trusted, and it would end up in the run's changes.
 */
export function mcpArgs(servers: Record<string, McpServerDefinition>): string[] {
  return Object.entries(servers).flatMap(([name, { command, args, env }]) => {
    const key = `mcp_servers.${/^[\w-]+$/.test(name) ? name : JSON.stringify(name)}`
    // TOML strings and arrays of strings are written the same way as in JSON.
    return [
      '-c',
      `${key}.command=${JSON.stringify(command)}`,
      // The step's author attached it, which is the approval. Nobody is there to ask.
      '-c',
      `${key}.default_tools_approval_mode="approve"`,
      ...(args != null ? ['-c', `${key}.args=${JSON.stringify(args)}`] : []),
      ...Object.entries(env ?? {}).flatMap(([variable, value]) => ['-c', `${key}.env.${variable}=${JSON.stringify(value)}`]),
      // Shopfloor's own tools may wait for a person
      ...(name === SHOPFLOOR_SERVER ? ['-c', `${key}.tool_timeout_sec=${WAIT_FOR_PERSON_S}`] : [])
    ]
  })
}

function parseEvent(line: string): CodexEvent | null {
  try {
    const value: unknown = JSON.parse(line)
    return value != null && typeof value === 'object' && 'type' in value ? (value as CodexEvent) : null
  } catch {
    return null
  }
}

function* toMessages(event: CodexEvent): Generator<AgentMessage> {
  const timestamp = Date.now()
  if (event.type === 'turn.completed') {
    const { input_tokens: inputTokens, output_tokens: outputTokens } = event.usage ?? {}
    if (inputTokens != null || outputTokens != null) {
      yield { type: 'token', content: '', timestamp, inputTokens, outputTokens }
    }
    return
  }

  const item = event.item
  if (item == null) return
  const id = item.id ?? ''
  const call = (name: string, args: unknown): AgentMessage => ({
    type: 'tool-call',
    content: JSON.stringify({ id, name, args }),
    timestamp
  })
  const result = (name: string, content: string): AgentMessage => ({
    type: 'tool-result',
    content: JSON.stringify({ id, name, content }),
    timestamp
  })

  const toolName = item.type === 'mcp_tool_call' ? `${item.server ?? ''}.${item.tool ?? ''}` : 'shell'
  if (event.type === 'item.started') {
    if (item.type === 'command_execution') yield call(toolName, { command: item.command })
    if (item.type === 'mcp_tool_call') yield call(toolName, item.arguments ?? {})
  } else if (event.type === 'item.completed') {
    if (item.type === 'agent_message') yield { type: 'token', content: `${item.text ?? ''}\n`, timestamp }
    if (item.type === 'command_execution') {
      yield result(toolName, `${item.aggregated_output ?? ''}\n(exit code ${item.exit_code ?? 'none'})`.trim())
    }
    if (item.type === 'mcp_tool_call') {
      const answer = Array.isArray(item.result?.content)
        ? toResult({ content: item.result.content })
        : { content: item.error?.message ?? JSON.stringify(item.result ?? null) }
      yield { ...result(toolName, answer.content), ...(answer.images != null ? { images: answer.images } : {}) }
    }
    if (item.type === 'file_change') {
      const changes = (item.changes ?? []).map((change) => `${change.kind} ${change.path}`).join('\n')
      yield result('file_change', item.status === 'failed' ? `Failed: ${changes}` : changes)
    }
    if (item.type === 'error') yield { type: 'error', content: item.message ?? 'Codex reported an error', timestamp }
  }
}

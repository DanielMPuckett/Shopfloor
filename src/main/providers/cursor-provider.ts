import { execFile } from 'child_process'
import { promisify } from 'util'
import type { Provider, RunContext, AgentMessage } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { resolveAttachedMcpServers, writeCursorMcpConfig } from './mcp-config-files'

const execFileAsync = promisify(execFile)

// `cursor-agent -p --output-format json` emits a single JSON object on
// stdout once the run completes — there is no streaming/PTY output to read
// incrementally the way `cursor --background` had. Field casing is mixed
// and version-dependent per CLI changelog/forum reports as of writing: the
// envelope fields (type/subtype/is_error/result/session_id) are snake_case,
// while the `usage` sub-object (added in a later CLI version) uses
// camelCase keys. Treat every field here as version-dependent: if it's
// missing, usage is unavailable — never guessed.
interface CursorAgentJsonResult {
  type?: string
  subtype?: string
  is_error?: boolean
  result?: string
  session_id?: string
  usage?: {
    inputTokens?: number
    outputTokens?: number
    cacheReadTokens?: number
    cacheWriteTokens?: number
  }
}

// Output buffer for the one-shot JSON response. Agent transcripts can be
// long; the Node default (1 MB) is too small for a verbose run.
const MAX_BUFFER = 10 * 1024 * 1024

export class CursorProvider implements Provider {
  readonly name = 'cursor'

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const prompt = buildPrompt(step, context)
    const attachedServers = resolveAttachedMcpServers(step.mcp_servers, context.mcpServerDefinitions)
    const hasAttachedServers = Object.keys(attachedServers).length > 0
    if (hasAttachedServers) {
      await writeCursorMcpConfig(context.worktreePath, attachedServers)
    }

    let stdout: string
    try {
      // `-p` (print mode) is a one-shot, non-interactive call — no PTY is
      // needed since there's no TTY-dependent interaction to drive, just a
      // single process exit with a JSON blob on stdout.
      //
      // MCP tool attachment: Cursor's docs describe `--approve-mcps` as
      // working in print/headless mode (auto-approving the servers written
      // to .cursor/mcp.json, the same file the editor and `--background`
      // mode both read), so that flag path is kept rather than dropped.
      // However, multiple forum reports (as of writing) describe `-p` mode
      // failing to inject attached MCP servers' tools into the agent's
      // callable tool set at all, or doing so intermittently with multiple
      // stdio servers configured — a real, currently-unresolved reliability
      // gap in the installed CLI, not something Shopfloor can paper over by
      // writing the config differently. This is not elevated to a thrown
      // ProviderError because the documented/intended behavior is that MCP
      // tools *do* work here; see the implementation summary for the gap
      // this rests on and re-verify against a real CLI run if a step with
      // attached MCP tools appears to silently not use them.
      const args = [
        '-p',
        '--output-format',
        'json',
        ...(hasAttachedServers ? ['--approve-mcps'] : []),
        prompt
      ]
      const result = await execFileAsync('cursor-agent', args, {
        cwd: context.worktreePath,
        maxBuffer: MAX_BUFFER,
        signal: context.signal
      })
      stdout = result.stdout
    } catch (err) {
      throw new ProviderError(
        `Cursor CLI failed: ${String(err)}`,
        'cursor',
        'Is cursor-agent installed and on PATH? Install the Cursor CLI from cursor.com/docs/cli',
        err
      )
    }

    let parsed: CursorAgentJsonResult
    try {
      parsed = JSON.parse(stdout.trim()) as CursorAgentJsonResult
    } catch (err) {
      throw new ProviderError(
        `Cursor CLI returned non-JSON output: ${stdout.slice(0, 200)}`,
        'cursor',
        'This may indicate an incompatible cursor-agent version — check `cursor-agent --version`',
        err
      )
    }

    if (parsed.is_error === true) {
      throw new ProviderError(
        `Cursor agent reported an error: ${parsed.result ?? '(no message)'}`,
        'cursor',
        'Check the prompt and the Cursor CLI auth/login state (`cursor-agent --help`)'
      )
    }

    // Loses live token-by-token streaming that `--background` had — `-p`
    // mode only returns the full response once the run is finished. A
    // single `token` message carrying the whole response text is the
    // closest equivalent available, not an incremental replacement.
    yield {
      type: 'token',
      content: parsed.result ?? '',
      timestamp: Date.now(),
      inputTokens: typeof parsed.usage?.inputTokens === 'number' ? parsed.usage.inputTokens : undefined,
      outputTokens: typeof parsed.usage?.outputTokens === 'number' ? parsed.usage.outputTokens : undefined
    }
  }

  async ping(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      execFile('cursor-agent', ['--version'], (err) => resolve(err == null))
    })
  }

  listModels(): string[] {
    return ['cursor']
  }
}

function buildPrompt(step: InvokeModelStep, context: RunContext): string {
  return [
    `Task: ${context.taskTitle}`,
    context.taskDescription,
    context.inputText ?? '',
    `Execute step "${step.name}".`,
    step.system_prompt != null ? `\nInstructions: ${step.system_prompt}` : ''
  ]
    .filter((s) => s !== '')
    .join('\n')
}

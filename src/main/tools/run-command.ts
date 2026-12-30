import type { AgentToolUse } from '../../shared/ipc-types'
import type { McpTool } from '../../shared/provider-types'
import { howItEnded, type RunSpaceRecord } from '../../shared/run-space'
import { RUN_COMMAND } from '../../shared/tool-servers'
import { whatHappened } from '../run-space/records'
import { commandInSpace } from '../run-space/use'

// ---------------------------------------------------------------------------
// How an agent runs commands when its step uses the Isolated run space. The AI
// tool's own commands are switched off: it stays outside, because it needs its
// sign-in and the address of its model, and no command should reach either.
// ---------------------------------------------------------------------------

/** Room for an answer in a model with a small context. The end says most about how it went. */
const MAX_ANSWER = 16_000
const MOST_LISTED = 20

export interface RunCommandContext {
  cwd: string
  env: Record<string, string>
  signal?: AbortSignal
  onUse: (use: AgentToolUse) => void
  onBlocked: (record: RunSpaceRecord) => void
}

export function runCommandTool({ cwd, env, signal, onUse, onBlocked }: RunCommandContext, run = commandInSpace): McpTool {
  // One at a time: two commands could change the same files
  let last: Promise<unknown> = Promise.resolve()
  const use = async (command: string): Promise<string> => {
    signal?.throwIfAborted()
    const record = (outcome: Pick<AgentToolUse, 'result' | 'problem'>): void =>
      onUse({ tool: 'isolated-run-space', action: 'run', input: JSON.stringify({ command }, null, 2), at: new Date().toISOString(), ...outcome })
    try {
      const done = await run({ command }, { cwd, env, signal })
      signal?.throwIfAborted()
      record({ result: { tool: 'isolated-run-space', action: 'run', passed: done.passed, summary: howItEnded(done, done.limits), measures: blockedList(done).map(({ name, value }) => ({ name, value, ok: false })) } })
      if (done.blocked.length > 0) onBlocked(done)
      return answer(done)
    } catch (err) {
      signal?.throwIfAborted()
      const problem = err instanceof Error ? err.message : String(err)
      record({ problem })
      return `Error: ${problem}`
    }
  }
  return {
    name: RUN_COMMAND,
    description:
      'Runs one shell command in your copy of the project and returns what it printed. It can only reach the files and internet addresses that the project allows. Programs it leaves running end with it, so start a server and use it in the same command.',
    inputSchema: {
      type: 'object',
      properties: { command: { type: 'string', description: 'The command to run, such as npm test' } },
      required: ['command']
    },
    call: ({ command }) => {
      if (typeof command !== 'string' || command.trim() === '') return Promise.resolve({ content: 'Error: "command" is missing.' })
      const turn = last.then(async () => ({ content: await use(command) }))
      last = turn.catch(() => undefined)
      return turn
    }
  }
}

function blockedList({ blocked }: RunSpaceRecord): Array<{ name: string; value: string }> {
  return blocked.slice(0, MOST_LISTED).map((attempt) => ({ name: attempt.target, value: whatHappened(attempt) }))
}

/** What was blocked, for the person who follows the run. */
export function blockedInWords(record: RunSpaceRecord): string {
  const more = record.blocked.length + record.moreBlocked - Math.min(record.blocked.length, MOST_LISTED)
  return [`The run space blocked this for "${record.command}":`, ...blockedList(record).map(({ name, value }) => `- ${name}: ${value}`), ...(more > 0 ? [`- and ${more} more`] : [])].join('\n')
}

function answer(record: RunSpaceRecord): string {
  const { output } = record
  return [
    howItEnded(record, record.limits),
    ...(record.blocked.length > 0 ? [blockedInWords(record), 'Only a person can allow more. Go on without it, or say in your answer what is needed and why.'] : []),
    output.trim() === '' ? 'It printed nothing.' : `It printed:\n${output.length > MAX_ANSWER ? `(the start is left out)\n${output.slice(-MAX_ANSWER)}` : output}`
  ].join('\n\n')
}

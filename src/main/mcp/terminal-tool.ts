import type { ChildProcess } from 'child_process'
import type { McpTool, McpToolResult } from '../../shared/provider-types'
import { killTreeOnAbort, spawnTree } from '../process-tree'

// ---------------------------------------------------------------------------
// M4-03: agent-facing terminal tool — a one-shot "run a command, get the
// result" MCP tool, registered under server name 'shopfloor-terminal' (see
// runner.ts's `registerMcpTool` call site). A project opts a step into it the
// same way as any other M4-02-gated tool: declaring 'shopfloor-terminal' in
// that step's own `mcp_servers` array.
//
// This is NOT the interactive PTY session `terminal/interactive-session.ts`
// manages for the human-facing terminal UI (M4-04) — that's a long-lived,
// bidirectional session. This tool runs one command to completion and
// reports stdout/stderr/exit code back as the tool result, matching the
// 'custom'/'run-shell' step executors' own `spawn(cmd, [], { shell: true,
// cwd })` convention (runner.ts) rather than inventing a second process-
// spawning idiom.
//
// `cwd` is never read from the model-supplied args — it's injected ambiently
// by runner.ts's tool dispatch (see `bindToolCwd`) from the step's own
// worktree path, the same path every other step type already runs its shell
// commands in. That is only where a command starts: unlike the commands Claude
// and Codex run themselves, nothing stops it from reaching the rest of the
// computer. Attaching this tool to a step is the developer's decision to allow
// that.
// ---------------------------------------------------------------------------

interface TerminalExecResult {
  stdout: string
  stderr: string
  exitCode: number | null
}

function runCommand(command: string, cwd: string, signal?: AbortSignal): Promise<TerminalExecResult> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let child: ChildProcess
    try {
      child = spawnTree(command, [], { shell: true, cwd })
      killTreeOnAbort(child, signal)
    } catch (err) {
      resolve({ stdout: '', stderr: (err as Error).message, exitCode: 1 })
      return
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('close', (code) => {
      resolve({ stdout, stderr, exitCode: code })
    })
    child.on('error', (err) => {
      resolve({ stdout, stderr: stderr + err.message, exitCode: 1 })
    })
  })
}

/**
 * Builds the `terminal_exec` McpTool. `args.command` is the shell command to
 * run; `args.cwd`, if present, is the worktree path to run it in (ambiently
 * supplied by runner.ts's dispatch, not something a project or model needs to
 * pass explicitly — see module comment above). Falls back to `process.cwd()`
 * only when no cwd was bound, which should not happen via the real
 * `mcp_servers` dispatch path.
 */
export function createTerminalExecTool(): McpTool {
  return {
    name: 'terminal_exec',
    description: 'Runs one shell command in the project folder and returns its output and exit code.',
    inputSchema: {
      type: 'object',
      properties: { command: { type: 'string', description: 'The command to run, such as npm test' } },
      required: ['command']
    },
    async call(args: Record<string, unknown>, signal?: AbortSignal): Promise<McpToolResult> {
      const command = typeof args.command === 'string' ? args.command : ''
      const cwd = typeof args.cwd === 'string' && args.cwd !== '' ? args.cwd : process.cwd()

      if (command.trim() === '') {
        return {
          content: JSON.stringify({
            stdout: '',
            stderr: 'terminal_exec: no "command" argument provided',
            exitCode: 1
          })
        }
      }

      const result = await runCommand(command, cwd, signal)
      return { content: JSON.stringify(result) }
    }
  }
}

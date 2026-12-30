import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createTerminalExecTool } from '../mcp/terminal-tool'

// ---------------------------------------------------------------------------
// M4-03: unit tests for the `terminal_exec` MCP tool itself, run against a
// real child process (no `child_process` mock here, unlike pipeline.test.ts)
// so these genuinely prove a real command's stdout/stderr/exit code come
// back, and that the command actually ran in the `cwd` passed through args —
// the same cwd runner.ts's `bindToolCwd` binds from the step's own
// worktreePath. See runner.ts's `bindToolCwd` and the integration-level
// pipeline.test.ts coverage for how that binding is wired end to end.
// ---------------------------------------------------------------------------

describe('createTerminalExecTool', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  function makeTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'shopfloor-terminal-tool-'))
    tempDirs.push(dir)
    return dir
  }

  it('returns real stdout, stderr, and a zero exit code for a successful command', async () => {
    const tool = createTerminalExecTool()
    const cwd = makeTempDir()

    const result = await tool.call({
      command: `node -e "console.log('hello-stdout'); console.error('hello-stderr')"`,
      cwd
    })

    const parsed = JSON.parse(result.content) as { stdout: string; stderr: string; exitCode: number }
    expect(parsed.stdout).toContain('hello-stdout')
    expect(parsed.stderr).toContain('hello-stderr')
    expect(parsed.exitCode).toBe(0)
  })

  it('returns a non-zero exit code when the command fails', async () => {
    const tool = createTerminalExecTool()
    const cwd = makeTempDir()

    const result = await tool.call({ command: `node -e "process.exit(7)"`, cwd })

    const parsed = JSON.parse(result.content) as { exitCode: number }
    expect(parsed.exitCode).toBe(7)
  })

  it('runs the command in the given cwd', async () => {
    const tool = createTerminalExecTool()
    const cwd = makeTempDir()

    await tool.call({
      command: `node -e "require('fs').writeFileSync('marker.txt', 'x')"`,
      cwd
    })

    expect(existsSync(join(cwd, 'marker.txt'))).toBe(true)
  })

  it('reports a clear error without spawning anything when no command is given', async () => {
    const tool = createTerminalExecTool()

    const result = await tool.call({ cwd: makeTempDir() })

    const parsed = JSON.parse(result.content) as { stdout: string; stderr: string; exitCode: number }
    expect(parsed.exitCode).toBe(1)
    expect(parsed.stderr).toMatch(/no "command" argument/i)
  })
})

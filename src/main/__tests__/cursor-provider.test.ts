import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFile, rm } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import type { InvokeModelStep } from '@shared/pipeline-types'
import type { RunContext, AgentMessage } from '@shared/provider-types'
import { ProviderError } from '@shared/provider-types'

// M5-06: CursorProvider now shells out to the one-shot
// `cursor-agent -p --output-format json` CLI via execFile instead of
// streaming `cursor --background` through the shared PTY driver — so this
// mocks child_process.execFile directly rather than pty-utils.
//
// The real child_process.execFile carries a util.promisify.custom
// implementation so promisify(execFile) resolves {stdout, stderr} instead
// of generic promisify's "just the first callback arg" default. The mock
// below has to redeclare that custom symbol too, or CursorProvider's
// `promisify(execFile)` call resolves to the bare stdout string and
// `result.stdout` in the implementation would read as undefined.
const mockExecFile = vi.hoisted(() => {
  const fn = vi.fn() as ReturnType<typeof vi.fn> & {
    [key: symbol]: (file: string, args: string[], options: unknown) => Promise<{ stdout: string; stderr: string }>
  }
  fn[Symbol.for('nodejs.util.promisify.custom')] = (file: string, args: string[], options: unknown) =>
    new Promise((resolve, reject) => {
      fn(file, args, options, (err: Error | null, stdout?: string, stderr?: string) => {
        if (err != null) reject(err)
        else resolve({ stdout: stdout ?? '', stderr: stderr ?? '' })
      })
    })
  return fn
})
vi.mock('child_process', () => ({
  execFile: mockExecFile
}))

import { CursorProvider } from '../providers/cursor-provider'

// execFile is mocked in both its callback form (used directly by ping())
// and its promisify()'d form (used by execute()). promisify(execFile)
// calls the mock with (file, args, options, callback) and expects the
// callback to be invoked — so the mock implementation below drives
// whichever callback it was given, keyed by the fixed stdout/error to
// return for that call.
function mockExecFileOnce(result: { stdout?: string; error?: Error }): void {
  mockExecFile.mockImplementationOnce((...callArgs: unknown[]) => {
    const callback = callArgs[callArgs.length - 1] as (err: Error | null, stdout?: string, stderr?: string) => void
    if (result.error != null) {
      callback(result.error)
    } else {
      callback(null, result.stdout ?? '', '')
    }
  })
}

describe('CursorProvider — invocation, usage parsing, MCP passthrough', () => {
  const worktreePath = join(tmpdir(), `sf-cursor-provider-${Date.now()}`)
  const baseContext: RunContext = {
    taskTitle: 'Title',
    taskDescription: 'Description',
    worktreePath,
    runId: 'r1',
    portEnv: {}
  }
  const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'cursor' }

  afterEach(async () => {
    mockExecFile.mockReset()
    await rm(worktreePath, { recursive: true, force: true })
  })

  it('invokes cursor-agent in one-shot -p/--output-format json mode with the prompt as an argument', async () => {
    mockExecFileOnce({ stdout: JSON.stringify({ type: 'result', is_error: false, result: 'done' }) })

    const provider = new CursorProvider()
    const messages: AgentMessage[] = []
    for await (const msg of provider.execute(step, baseContext)) messages.push(msg)

    expect(mockExecFile).toHaveBeenCalledWith(
      'cursor-agent',
      expect.arrayContaining(['-p', '--output-format', 'json']),
      expect.objectContaining({ cwd: worktreePath }),
      expect.any(Function)
    )
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ type: 'token', content: 'done' })
  })

  it('puts the input from earlier steps in the prompt', async () => {
    mockExecFileOnce({ stdout: JSON.stringify({ type: 'result', is_error: false, result: 'done' }) })
    for await (const _ of new CursorProvider().execute(step, { ...baseContext, inputText: 'INPUT' })) {
      // drain
    }
    const args = mockExecFile.mock.calls[0][1] as string[]
    expect(args[args.length - 1]).toContain('Description\nINPUT\nExecute step')
  })

  it('parses camelCase usage.inputTokens/outputTokens onto the yielded message when present', async () => {
    mockExecFileOnce({
      stdout: JSON.stringify({
        type: 'result',
        is_error: false,
        result: 'ok',
        usage: { inputTokens: 3, outputTokens: 6, cacheReadTokens: 12635, cacheWriteTokens: 3136 }
      })
    })

    const provider = new CursorProvider()
    const messages: AgentMessage[] = []
    for await (const msg of provider.execute(step, baseContext)) messages.push(msg)

    expect(messages[0]).toMatchObject({ inputTokens: 3, outputTokens: 6 })
  })

  it('leaves inputTokens/outputTokens undefined (unavailable, not guessed) when usage is absent', async () => {
    // Matches the shape some installed cursor-agent versions actually return
    // per forum reports — no `usage` key at all.
    mockExecFileOnce({
      stdout: JSON.stringify({
        type: 'result',
        subtype: 'success',
        is_error: false,
        duration_ms: 1234,
        result: 'ok',
        session_id: 'abc',
        request_id: ''
      })
    })

    const provider = new CursorProvider()
    const messages: AgentMessage[] = []
    for await (const msg of provider.execute(step, baseContext)) messages.push(msg)

    expect(messages[0].inputTokens).toBeUndefined()
    expect(messages[0].outputTokens).toBeUndefined()
  })

  it('throws a ProviderError when cursor-agent reports is_error', async () => {
    mockExecFileOnce({ stdout: JSON.stringify({ type: 'result', is_error: true, result: 'auth required' }) })

    const provider = new CursorProvider()
    await expect(async () => {
      for await (const _ of provider.execute(step, baseContext)) {
        // drain
      }
    }).rejects.toThrow(ProviderError)
  })

  it('throws a ProviderError when stdout is not valid JSON', async () => {
    mockExecFileOnce({ stdout: 'not json' })

    const provider = new CursorProvider()
    await expect(async () => {
      for await (const _ of provider.execute(step, baseContext)) {
        // drain
      }
    }).rejects.toThrow(ProviderError)
  })

  it('throws a ProviderError with an install hint when the cursor-agent binary is missing', async () => {
    mockExecFileOnce({ error: Object.assign(new Error('spawn cursor-agent ENOENT'), { code: 'ENOENT' }) })

    const provider = new CursorProvider()
    await expect(async () => {
      for await (const _ of provider.execute(step, baseContext)) {
        // drain
      }
    }).rejects.toThrow(/cursor-agent/)
  })

  it('writes .cursor/mcp.json and adds --approve-mcps when tools are attached', async () => {
    mockExecFileOnce({ stdout: JSON.stringify({ type: 'result', is_error: false, result: 'ok' }) })
    const stepWithTools: InvokeModelStep = { ...step, mcp_servers: ['playwright'] }
    const context: RunContext = {
      ...baseContext,
      mcpServerDefinitions: { playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } }
    }

    const provider = new CursorProvider()
    for await (const _ of provider.execute(stepWithTools, context)) {
      // drain
    }

    const json = await readFile(join(worktreePath, '.cursor', 'mcp.json'), 'utf-8')
    expect(JSON.parse(json)).toEqual({ mcpServers: { playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } } })

    expect(mockExecFile).toHaveBeenCalledWith(
      'cursor-agent',
      expect.arrayContaining(['--approve-mcps']),
      expect.anything(),
      expect.any(Function)
    )
  })

  it('omits --approve-mcps and writes no config file when no tools are attached', async () => {
    mockExecFileOnce({ stdout: JSON.stringify({ type: 'result', is_error: false, result: 'ok' }) })

    const provider = new CursorProvider()
    for await (const _ of provider.execute(step, baseContext)) {
      // drain
    }

    await expect(readFile(join(worktreePath, '.cursor', 'mcp.json'), 'utf-8')).rejects.toThrow()
    const [, calledArgs] = mockExecFile.mock.calls[0]
    expect(calledArgs).not.toContain('--approve-mcps')
  })
})

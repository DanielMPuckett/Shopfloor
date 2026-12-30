import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { delimiter, join } from 'path'
import type { InvokeModelStep } from '@shared/pipeline-types'
import type { AgentMessage, RunContext } from '@shared/provider-types'
import { GrokProvider, agentFile, grokArgs, hidePipes } from '../providers/grok-provider'
import { missingProviderMessage } from '../providers/missing-provider'

// A small program named `grok` stands in for the real one: it notes how it was
// called, prints the given events and exits with the given code. The events are
// the ones Grok Build 1.0.116 prints.

let dir: string
let context: RunContext
const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'grok' }

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-grok-test-'))
  context = { taskTitle: 'Title', taskDescription: 'Description', worktreePath: dir, runId: 'r1', portEnv: {} }
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

function installGrok(events: object[], { exitCode = 0, stderr = '', hang = false } = {}): void {
  const script = `
const { readFileSync, writeFileSync } = require('fs')
const args = process.argv.slice(2)
const file = (flag) => (args.includes(flag) ? readFileSync(args[args.indexOf(flag) + 1], 'utf8') : null)
writeFileSync(${JSON.stringify(join(dir, 'call.json'))}, JSON.stringify({ args, prompt: file('--prompt-file'), agent: file('--agent') }))
process.stdout.write(${JSON.stringify(events.map((event) => `${JSON.stringify(event)}\n`).join(''))})
process.stderr.write(${JSON.stringify(stderr)})
process.exitCode = ${exitCode}
if (${hang}) setInterval(() => {}, 1000)
`
  writeFileSync(join(dir, 'grok.cjs'), script)
  writeFileSync(join(dir, 'grok'), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'grok.cjs')}" "$@"\n`)
  chmodSync(join(dir, 'grok'), 0o755)
  writeFileSync(join(dir, 'grok.cmd'), `@"${process.execPath}" "${join(dir, 'grok.cjs')}" %*\r\n`)
  vi.stubEnv('PATH', `${dir}${delimiter}${process.env['PATH'] ?? ''}`)
}

const call = (): { args: string[]; prompt: string; agent: string | null } =>
  JSON.parse(readFileSync(join(dir, 'call.json'), 'utf8'))

async function run(ctx: Partial<RunContext> = {}, s = step): Promise<AgentMessage[]> {
  const out: AgentMessage[] = []
  for await (const message of new GrokProvider().execute(s, { ...context, ...ctx })) out.push(message)
  return out
}

const ended = {
  type: 'end',
  stopReason: 'end_turn',
  usage: { input_tokens: 100, cache_read_input_tokens: 50, cache_creation_input_tokens: 0, output_tokens: 35 }
}

describe('GrokProvider', () => {
  it('gives the prompt in a file outside the copy, and removes it afterwards', async () => {
    installGrok([ended])
    await run({ canEdit: true, inputText: 'INPUT' }, { ...step, model: 'grok/some-model' })
    const { args, prompt } = call()
    expect(prompt).toContain('Description\nINPUT\nExecute step')
    expect(args.join(' ')).toContain('--model some-model')
    const promptPath = args[args.indexOf('--prompt-file') + 1]
    expect(promptPath.startsWith(dir)).toBe(false)
    expect(existsSync(promptPath)).toBe(false)
  })

  it("shows Grok Build's answer, tool calls and usage", async () => {
    installGrok([
      { type: 'text', data: 'I will ' },
      { type: 'text', data: 'look.' },
      { type: 'usage' },
      { type: 'tool_call', toolCallId: 'c1', toolName: 'run_terminal_command', status: 'pending', rawInput: { command: 'ls' } },
      { type: 'tool_call_update', toolCallId: 'c1', status: 'in_progress', content: [] },
      { type: 'tool_call_update', toolCallId: 'c1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'a.txt\n' } }], rawOutput: { exit_code: 0 } },
      { type: 'tool_call', toolCallId: 'c2', toolName: 'write', rawInput: { file_path: 'b.txt' } },
      { type: 'tool_call_update', toolCallId: 'c2', status: 'completed', content: [{ type: 'diff', path: '/copy/b.txt' }], rawOutput: {} },
      { type: 'tool_call', toolCallId: 'c3', toolName: 'use_tool', rawInput: { tool_name: 'github__find', tool_input: { q: 'x' } } },
      { type: 'tool_call_update', toolCallId: 'c3', status: 'completed', content: [], rawOutput: { output: 'found' } },
      { type: 'text', data: 'Done.' },
      ended
    ])
    const out = await run()
    const parsed = out.filter((m) => m.type.startsWith('tool')).map((m) => JSON.parse(m.content))
    expect(parsed).toEqual([
      { id: 'c1', name: 'run_terminal_command', args: { command: 'ls' } },
      { id: 'c1', name: 'run_terminal_command', content: 'a.txt\n(exit code 0)' },
      { id: 'c2', name: 'write', args: { file_path: 'b.txt' } },
      { id: 'c2', name: 'write', content: 'changed /copy/b.txt' },
      { id: 'c3', name: 'github__find', args: { q: 'x' } },
      { id: 'c3', name: 'github__find', content: '{"output":"found"}' }
    ])
    expect(out.filter((m) => m.type === 'token').map((m) => m.content).join('')).toBe('I will look.\nDone.')
    expect(out.at(-1)).toMatchObject({ inputTokens: 150, outputTokens: 35 })
  })

  it('passes attached MCP servers along', async () => {
    installGrok([ended])
    await run(
      { canEdit: true, mcpServerDefinitions: { github: { command: 'npx', args: ['-y', 'server'] } } },
      { ...step, mcp_servers: ['github'] }
    )
    expect(call().agent).toContain('mcpServers: [{"github":{"command":"npx","args":["-y","server"]}}]')
  })

  it('fails and says what Grok Build was not allowed to do', async () => {
    installGrok([{ type: 'end', stopReason: 'cancelled' }], {
      stderr: 'permission required: Write `/etc/x` was not run, as a headless run cannot ask for approval\n'
    })
    await expect(run()).rejects.toThrow(/asked for something it may not do: Write `\/etc\/x`/)
  })

  it('fails with the reason when Grok Build reports an error', async () => {
    installGrok([{ type: 'error', message: 'Unauthorized (401)' }], { exitCode: 1 })
    await expect(run()).rejects.toThrow('Grok Build did not finish (exit code 1): Unauthorized (401)')
  })

  it('fails when the model stops before it is done', async () => {
    installGrok([{ type: 'end', stopReason: 'max_tokens' }])
    await expect(run()).rejects.toThrow('max_tokens')
  })

  it('ends Grok Build when the run is stopped', async () => {
    installGrok([{ type: 'text', data: 'working' }], { hang: true })
    const controller = new AbortController()
    const running = async (): Promise<void> => {
      for await (const _ of new GrokProvider().execute(step, { ...context, signal: controller.signal })) controller.abort()
    }
    await expect(running()).rejects.toThrow('did not finish')
  })

  it('fails and says how to install it when it is missing', async () => {
    vi.stubEnv('PATH', dir)
    await expect(run()).rejects.toMatchObject({
      message: expect.stringContaining('could not be started'),
      recoveryHint: expect.stringContaining('npm install -g @xai-official/grok')
    })
  })
})

describe('what Grok Build may do', () => {
  const files = { promptPath: 'p', agentPath: 'a', servers: {} }
  const args = (canEdit: boolean, platform: NodeJS.Platform, servers = {}): string =>
    grokArgs(step, { ...context, canEdit }, { ...files, servers }, platform).join(' ')

  it('works without asking only inside its sandbox', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      expect(args(true, platform)).toContain('--sandbox workspace --always-approve')
    }
    expect(args(true, 'win32')).not.toContain('--always-approve')
    expect(args(false, 'linux')).not.toContain('--always-approve')
  })

  it('has no commands on Windows, where there is no sandbox', () => {
    expect(args(true, 'win32')).toContain('--permission-mode dontAsk --allow Edit(./**)')
    expect(args(true, 'win32')).toMatch(/--disallowed-tools \S*run_terminal_command/)
  })

  it('has only file tools of its own when its commands go through the run space', () => {
    for (const platform of ['linux', 'win32'] as const) {
      const given = grokArgs({ ...step, run_space: true }, { ...context, canEdit: true }, files, platform).join(' ')
      expect(given).toContain('--disable-web-search --tools read_file,')
      expect(given).not.toMatch(/--tools \S*(run_terminal_command|workflow|monitor)/)
    }
  })

  it('can only read when a text answer is wanted', () => {
    expect(args(false, 'win32')).toContain('--permission-mode dontAsk --tools read_file,grep,list_dir')
  })

  it("does not reach the person's own MCP servers when the step has none", () => {
    expect(args(true, 'linux')).toContain('--deny MCPTool')
    expect(args(true, 'win32', { github: { command: 'x' } })).toContain('--allow MCPTool(github__*)')
  })

  it.skipIf(process.platform === 'win32')('hides named pipes, which it would wait on forever', () => {
    const folder = mkdtempSync(join(tmpdir(), "grok's pipes "))
    try {
      // Stands in for the real bwrap and prints what it is given.
      writeFileSync(join(folder, 'bwrap'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o700 })
      const env = { PATH: `${folder}:${process.env['PATH']}` }
      expect(hidePipes([], folder, env)).toBe(env)

      const given = ['--bind', '/', '/', '--', 'grok', '--', 'a b']
      const output = execFileSync('bwrap', given, { env: hidePipes(['/tmp/a', "/tmp/b 'c'"], folder, env) })
      const empty = join(folder, 'empty')
      expect(output.toString().trim().split('\n')).toEqual([
        ...['--bind', '/', '/', '--ro-bind', empty, '/tmp/a', '--ro-bind', empty, "/tmp/b 'c'"],
        ...['--', 'grok', '--', 'a b']
      ])
    } finally {
      rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  it('describes the servers in a header that Grok Build can read', () => {
    expect(agentFile({ a: { command: 'x' } })).toMatch(/^---\nname: shopfloor\n.*\nmcpServers: \[\{"a":\{"command":"x"\}\}\]\n---\n$/)
  })
})

it('tells an old pipeline that Cursor became Grok Build', () => {
  expect(missingProviderMessage('cursor')).toContain('from "cursor" to "grok"')
  expect(missingProviderMessage('other')).toBe('Unknown provider "other"')
})

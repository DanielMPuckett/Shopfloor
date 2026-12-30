import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { delimiter, join } from 'path'
import type { InvokeModelStep } from '@shared/pipeline-types'
import type { AgentMessage, RunContext } from '@shared/provider-types'
import { CodexProvider } from '../providers/codex-provider'

// A small program named `codex` stands in for the real one: it notes how it was
// called, prints the given events and exits with the given code. The events are
// the ones Codex 0.180.0 prints.

let dir: string
let context: RunContext
const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'codex' }

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-codex-'))
  context = { taskTitle: 'Title', taskDescription: 'Description', worktreePath: dir, runId: 'r1', portEnv: {} }
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

function installCodex(events: object[], { exitCode = 0, stderr = '', hang = false } = {}): void {
  const script = `
const { readFileSync, writeFileSync } = require('fs')
writeFileSync(${JSON.stringify(join(dir, 'call.json'))}, JSON.stringify({ args: process.argv.slice(2), prompt: readFileSync(0, 'utf8') }))
process.stdout.write(${JSON.stringify(events.map((event) => `${JSON.stringify(event)}\n`).join(''))})
process.stderr.write(${JSON.stringify(stderr)})
process.exitCode = ${exitCode}
if (${hang}) setInterval(() => {}, 1000)
`
  writeFileSync(join(dir, 'codex.cjs'), script)
  writeFileSync(join(dir, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'codex.cjs')}" "$@"\n`)
  chmodSync(join(dir, 'codex'), 0o755)
  writeFileSync(join(dir, 'codex.cmd'), `@"${process.execPath}" "${join(dir, 'codex.cjs')}" %*\r\n`)
  vi.stubEnv('PATH', `${dir}${delimiter}${process.env['PATH'] ?? ''}`)
}

const call = (): { args: string[]; prompt: string } => JSON.parse(readFileSync(join(dir, 'call.json'), 'utf8'))

async function run(ctx: Partial<RunContext> = {}, s = step): Promise<AgentMessage[]> {
  const out: AgentMessage[] = []
  for await (const message of new CodexProvider().execute(s, { ...context, ...ctx })) out.push(message)
  return out
}

const completed = { type: 'turn.completed', usage: { input_tokens: 150, output_tokens: 35 } }

describe('CodexProvider', () => {
  it('uses the non-interactive command, and lets only an agent step write', async () => {
    installCodex([completed])
    await run({ canEdit: true, inputText: 'INPUT' }, { ...step, model: 'codex/some-model' })
    expect(call().args).toEqual(['exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '--model', 'some-model', '-'])
    expect(call().prompt).toContain('Description\nINPUT\nExecute step')

    await run()
    expect(call().args).toEqual(['exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only', '-'])
  })

  it('has no commands or web search of its own when its commands go through the run space', async () => {
    installCodex([completed])
    await run({ canEdit: true }, { ...step, run_space: true })
    const given = call().args.join(' ')
    expect(given).toContain('features.shell_tool=false')
    expect(given).toContain('features.unified_exec=false')
    expect(given).toContain('web_search="disabled"')
    expect(call().prompt).toContain('run_command')
  })

  it("shows Codex's answer, commands, file changes and usage", async () => {
    const command = { id: 'c1', type: 'command_execution', command: 'ls', aggregated_output: 'a.txt\n', exit_code: 0 }
    installCodex([
      { type: 'thread.started', thread_id: 't' },
      { type: 'item.started', item: { ...command, aggregated_output: '', exit_code: null } },
      { type: 'item.completed', item: command },
      { type: 'item.completed', item: { id: 'f1', type: 'file_change', changes: [{ path: 'a.txt', kind: 'update' }], status: 'completed' } },
      { type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: 'Done.' } },
      completed
    ])
    const out = await run()
    expect(out.map((m) => m.type)).toEqual(['tool-call', 'tool-result', 'tool-result', 'token', 'token'])
    expect(JSON.parse(out[1].content)).toMatchObject({ id: 'c1', name: 'shell', content: expect.stringContaining('a.txt') })
    expect(JSON.parse(out[2].content)).toMatchObject({ content: 'update a.txt' })
    expect(out[3].content).toBe('Done.\n')
    expect(out[4]).toMatchObject({ inputTokens: 150, outputTokens: 35 })
  })

  it('passes attached MCP servers along', async () => {
    installCodex([completed])
    await run(
      { mcpServerDefinitions: { github: { command: 'npx', args: ['-y', 'server'] } } },
      { ...step, mcp_servers: ['github'] }
    )
    expect(call().args).toEqual(
      expect.arrayContaining(['mcp_servers.github.command="npx"', 'mcp_servers.github.args=["-y","server"]'])
    )
  })

  it('fails with the reason when the turn fails', async () => {
    installCodex([{ type: 'turn.failed', error: { message: 'no credit left' } }], { exitCode: 1 })
    await expect(run()).rejects.toThrow('Codex did not finish (exit code 1): no credit left')
  })

  it('fails when Codex exits with an error before it starts working', async () => {
    installCodex([], { exitCode: 2, stderr: "error: unexpected argument '--approval-mode'" })
    await expect(run()).rejects.toThrow(/exit code 2.*unexpected argument/)
  })

  it('fails when Codex exits normally without finishing a turn', async () => {
    installCodex([])
    await expect(run()).rejects.toThrow('did not finish')
  })

  it('does not fail on an error Codex recovered from', async () => {
    installCodex([{ type: 'error', message: 'Reconnecting... 1/5' }, completed])
    await expect(run()).resolves.toHaveLength(1)
  })

  it('ends Codex when the run is stopped', async () => {
    installCodex([{ type: 'item.completed', item: { type: 'agent_message', text: 'working' } }], { hang: true })
    const controller = new AbortController()
    const running = async (): Promise<void> => {
      for await (const _ of new CodexProvider().execute(step, { ...context, signal: controller.signal })) controller.abort()
    }
    await expect(running()).rejects.toThrow('did not finish')
  })
})

describe('CodexProvider without Codex', () => {
  it('fails and says how to install it', async () => {
    vi.stubEnv('PATH', dir)
    await expect(run()).rejects.toMatchObject({
      message: expect.stringContaining('could not be started'),
      recoveryHint: expect.stringContaining('npm install -g @openai/codex')
    })
  })
})

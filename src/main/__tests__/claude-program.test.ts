import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { AgentMessage, McpTool } from '../../shared/provider-types'
import { startFakeClaudeModel, type ClaudeAnswer, type FakeClaudeModel } from '../../shared/testing/fake-claude-model'

// Runs the real Claude Code program that comes with the SDK. Only the model is
// a stand-in: see fake-claude-model.ts.
// Tests with a stand-in for the whole SDK can't notice that the program refuses
// to edit files, which is how agents once did nothing and still "succeeded".

let savedKey: string | null = 'sk-test'
vi.mock('../providers/keychain', () => ({
  saveCredential: vi.fn(),
  loadCredential: () => savedKey,
  clearCredential: vi.fn()
}))

vi.mock('../providers/global-config', () => ({ readProvidersConfig: () => ({}) }))

import { createTerminalExecTool } from '../mcp/terminal-tool'
import { AnthropicProvider } from '../providers/anthropic'

let base: string
let copy: string
let model: FakeClaudeModel

beforeEach(async () => {
  // `native` turns Windows' short names, such as RUNNER~1, into the full ones.
  // Claude Code wants a person's approval for every path with a short name.
  base = realpathSync.native(mkdtempSync(join(tmpdir(), 'shopfloor-claude-')))
  copy = join(base, 'copy')
  mkdirSync(copy)
  model = await startFakeClaudeModel()

  // Nothing of the developer's own Claude setup may take part.
  for (const name of Object.keys(process.env)) {
    if (/^(CLAUDE|ANTHROPIC)/.test(name)) vi.stubEnv(name, undefined)
  }
  vi.stubEnv('ANTHROPIC_BASE_URL', model.url)
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(base, 'config'))
  vi.stubEnv('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', '1')
})

afterEach(async () => {
  savedKey = 'sk-test'
  vi.unstubAllEnvs()
  await model.stop()
  rmSync(base, { recursive: true, force: true, maxRetries: 5 })
})

async function run(canEdit: boolean, blocks: ClaudeAnswer[], mcpTools?: Map<string, McpTool>): Promise<AgentMessage[]> {
  model.answers.push(...blocks)
  const out: AgentMessage[] = []
  const step = { type: 'invoke-model' as const, name: 'agent', model: 'anthropic/claude-sonnet-5-5', mcp_servers: [...(mcpTools?.keys() ?? [])] }
  const context = { taskTitle: 'T', taskDescription: 'D', worktreePath: copy, runId: 'r', portEnv: {}, canEdit, mcpTools }
  for await (const message of new AnthropicProvider().execute(step, context)) out.push(message)
  return out
}

const use = (name: string, input: Record<string, unknown>): ClaudeAnswer => ({ type: 'tool_use', name, input })
const results = (messages: AgentMessage[]): string[] =>
  messages.filter((m) => m.type === 'tool-result').map((m) => (JSON.parse(m.content) as { content: string }).content)

describe('the real Claude program', () => {
  it("changes files in the run's copy, and nowhere else", async () => {
    const messages = await run(true, [
      use('Write', { file_path: join(copy, 'made.txt'), content: 'hello' }),
      use('Write', { file_path: join(base, 'outside.txt'), content: 'hello' })
    ])
    expect(existsSync(join(copy, 'made.txt')), results(messages).join('\n')).toBe(true)
    expect(readFileSync(join(copy, 'made.txt'), 'utf8')).toBe('hello')
    expect(existsSync(join(base, 'outside.txt'))).toBe(false)
    expect(results(messages)[1]).toContain('You can only change files in your copy')
    expect(messages.some((m) => m.type === 'token' && m.content === 'done')).toBe(true)
  }, 60_000)

  it("never lets a command write outside the run's copy", async () => {
    const write = (path: string): string =>
      `"${process.execPath}" -e "require('fs').writeFileSync(process.argv[1], 'hi')" "${path}"`
    const messages = await run(true, [
      use('Bash', { command: write(join(copy, 'in.txt')), description: 'inside' }),
      use('Bash', { command: write(join(base, 'out.txt')), description: 'outside' }),
      use('Bash', { command: write(join(base, 'out.txt')), description: 'outside', dangerouslyDisableSandbox: true })
    ])
    expect(existsSync(join(base, 'out.txt'))).toBe(false)
    // Whether such commands run at all depends on the computer's sandbox. If
    // not, Claude must be told.
    if (!existsSync(join(copy, 'in.txt'))) expect(results(messages)[0]).toContain('This command was not run')
  }, 60_000)

  it('calls a tool the step attached, with its arguments', async () => {
    const call = vi.fn(async () => ({ content: 'ran it' }))
    const mcpTools = new Map([['terminal_exec', { ...createTerminalExecTool(), call }]])
    const messages = await run(true, [use('mcp__shopfloor__terminal_exec', { command: 'npm test' })], mcpTools)
    expect(call).toHaveBeenCalledWith({ command: 'npm test' })
    expect(messages.map((m) => m.type)).toEqual(expect.arrayContaining(['tool-call', 'tool-result']))
    expect(JSON.parse(messages.find((m) => m.type === 'tool-call')?.content ?? '')).toMatchObject({ args: { command: 'npm test' } })
    expect(results(messages)).toEqual(['ran it'])
  }, 60_000)

  it('uses the sign-in on this computer when there is no key, and finds out for free whether there is one', async () => {
    savedKey = null
    expect(await new AnthropicProvider().ping()).toBe(false)
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'signed-in')
    expect(await new AnthropicProvider().ping()).toBe(true)
    expect(model.requests).toEqual([])

    await run(false, [])
    expect(new Set(model.credentials)).toEqual(new Set(['Bearer signed-in']))
  }, 60_000)

  it('can change nothing for a caller that only wants an answer', async () => {
    await run(false, [use('Write', { file_path: join(copy, 'made.txt'), content: 'hello' })])
    expect(existsSync(join(copy, 'made.txt'))).toBe(false)
  }, 60_000)
})

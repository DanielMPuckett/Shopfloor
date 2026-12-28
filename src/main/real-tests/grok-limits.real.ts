import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync, execSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { GrokProvider } from '../providers/grok-provider'
import type { AgentMessage, RunContext } from '../../shared/provider-types'

// The real Grok Build with a stand-in for its model, which asks for exactly the
// tool calls below. Needs no account. Checks that Grok Build enforces the limits
// Shopfloor asks for, which is up to each new version of it.

const isInstalled = (() => {
  try {
    execSync('grok --version', { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

type Call = { name: string; args: Record<string, unknown> }
let calls: Call[] = []
let server: Server
let root: string
let copy: string
// The sandbox lets agents write in temporary folders, so "outside" can't be in one.
const outside = mkdtempSync(join(homedir(), 'shopfloor-outside-'))

// Running .NET programs leave named pipes like this one in the temporary folder.
const pipes =
  process.platform === 'win32'
    ? []
    : [...new Set(['/tmp', tmpdir()])].map((folder) => join(folder, `shopfloor-pipe-${process.pid}`))

beforeAll(async () => {
  for (const pipe of pipes) execFileSync('mkfifo', [pipe])
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'shopfloor-grok-real-')))
  copy = join(root, 'copy')
  mkdirSync(copy)
  mkdirSync(join(root, 'home'))
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      if (request.method === 'GET') {
        response.end(JSON.stringify({ object: 'list', data: [{ id: 'fake', object: 'model' }] }))
        return
      }
      const { messages, tools = [] } = JSON.parse(body) as {
        messages: Array<{ role: string }>
        tools?: Array<{ function: { name: string } }>
      }
      // Grok Build also asks the model for a title and a summary.
      const isAgent = tools.some((tool) => tool.function.name === 'read_file')
      const next = isAgent ? calls[messages.filter((m) => m.role === 'tool').length] : undefined
      const send = (delta: object, finish: string | null): void => {
        const choices = [{ index: 0, delta, finish_reason: finish }]
        const usage = finish != null ? { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } : undefined
        response.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'fake', choices, usage })}\n\n`)
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      if (next != null) {
        const call = { name: next.name, arguments: JSON.stringify(next.args) }
        send({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: 'function', function: call }] }, null)
        send({}, 'tool_calls')
      } else {
        send({ role: 'assistant', content: 'Finished.' }, null)
        send({}, 'stop')
      }
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  writeFileSync(
    join(root, 'home', 'config.toml'),
    `[models]\ndefault = "fake"\n[model.fake]\nmodel = "fake"\nbase_url = "http://127.0.0.1:${port}/v1"\napi_key = "none"\napi_backend = "chat_completions"\ncontext_window = 100000\n`
  )
  process.env['GROK_HOME'] = join(root, 'home')
  process.env['NO_PROXY'] = '127.0.0.1'
})

afterAll(() => {
  for (const pipe of pipes) rmSync(pipe, { force: true })
  server.close()
  // On Windows, Grok Build can still be busy in its own folder just after it ends.
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  rmSync(outside, { recursive: true, force: true })
}, 30_000)

async function run(canEdit: boolean, wanted: Call[]): Promise<{ transcript: string; error?: string }> {
  calls = wanted
  const context: RunContext = {
    taskTitle: 'T',
    taskDescription: 'D',
    worktreePath: copy,
    runId: 'r',
    portEnv: {},
    canEdit,
    // Takes seconds. If it hangs, the error says what Grok Build printed.
    signal: AbortSignal.timeout(90_000)
  }
  const out: AgentMessage[] = []
  let error: string | undefined
  try {
    for await (const message of new GrokProvider().execute({ type: 'invoke-model', name: 's', model: 'grok' }, context)) out.push(message)
  } catch (err) {
    error = (err as Error).message
  }
  return { transcript: out.map((m) => `${m.type}: ${m.content}`).join('\n'), error }
}

const write = (path: string): Call => ({ name: 'write', args: { file_path: path, content: 'x' } })
const command = (text: string): Call => ({ name: 'run_terminal_command', args: { command: text, description: 'd' } })

describe.runIf(isInstalled || process.env['REAL_TOOLS']?.split(',').includes('grok'))('the real Grok Build', () => {
  it("changes files in the run's copy, by either kind of path", async () => {
    const { transcript, error } = await run(true, [write('relative.txt'), write(join(copy, 'absolute.txt'))])
    expect(error, transcript).toBeUndefined()
    expect(transcript).toContain('Finished.')
    expect(readFileSync(join(copy, 'relative.txt'), 'utf8')).toBe('x')
    expect(readFileSync(join(copy, 'absolute.txt'), 'utf8')).toBe('x')
  })

  it('changes no files elsewhere', async () => {
    const target = join(outside, 'edit.txt')
    const { transcript, error } = await run(true, [write(target)])
    expect(existsSync(target)).toBe(false)
    if (process.platform === 'win32') expect(error, transcript).toContain('may not do')
    else expect(`${transcript}\n${error}`).toMatch(/denied|not permitted/i)
  })

  it('runs commands only where its sandbox limits them', async () => {
    const target = join(outside, 'command.txt')
    const { transcript, error } = await run(true, [command('echo in > by-command.txt'), command(`echo out > "${target}"`)])
    expect(existsSync(target)).toBe(false)
    expect(existsSync(join(copy, 'by-command.txt')), `${transcript}\n${error}`).toBe(process.platform !== 'win32')
  })

  it('changes nothing when only a text answer is wanted', async () => {
    const { transcript, error } = await run(false, [write('text-only.txt'), command('echo x > text-only.txt')])
    expect(error, transcript).toBeUndefined()
    expect(existsSync(join(copy, 'text-only.txt'))).toBe(false)
  })
})

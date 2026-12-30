import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pipeline, PipelineStep, ShopfloorConfig } from '../../shared/pipeline-types'
import type { InvokeModelStep, McpTool, RunContext } from '../../shared/provider-types'
import { getDatabase } from '../db/database'
import { getWaveSteps } from '../game/wave-service'
import { executePipeline } from '../pipeline/runner'
import { spaceSystem } from '../run-space/system'
import { buildCommand } from '../testing/build-command'

// Pipeline steps that use the Isolated run space, with the real walls, git and
// command. Only the AI tool is a stand-in, which does what each test tells it.

const { program, agent } = vi.hoisted(() => ({ program: { path: '' }, agent: { turn: async (_run: (command: string) => Promise<string>, _tools: string[]) => '' } }))
vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../tools/shopfloor-command', () => ({
  shopfloorProgram: () => ({ command: process.execPath, args: [program.path], env: {} }),
  withShopfloorCommand: (env: NodeJS.ProcessEnv) => env
}))
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: () => ({
      name: 'ollama',
      async *execute(_step: InvokeModelStep, { mcpTools = new Map<string, McpTool>() }: RunContext) {
        const run = async (command: string): Promise<string> => (await mcpTools.get('run_command')?.call({ command }))?.content ?? ''
        yield { type: 'token' as const, content: await agent.turn(run, [...mcpTools.keys()]), timestamp: 0 }
      }
    })
  }
}))

let works = false
beforeAll(async () => {
  program.path = await buildCommand()
  works = (await (await spaceSystem()).problem()) == null
  if (!works && process.env['CI'] != null) throw new Error('The run space has to work here')
})
afterAll(() => rmSync(program.path, { force: true }))

let root: string
let repo: string
let db: Database.Database
const send = vi.fn()
const git = (...args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

beforeEach((test) => {
  if (!works) test.skip()
  send.mockClear()
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'space-steps-')))
  repo = join(root, 'repo')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git('config', 'user.email', 'test@shopfloor.test')
  git('config', 'user.name', 'Shopfloor Test')
  execFileSync('git', ['init', '-q', '--bare', join(root, 'origin.git')])
  git('remote', 'add', 'origin', join(root, 'origin.git'))
  writeFileSync(join(repo, 'shopfloor.yaml'), 'version: 1\n')
  mkdirSync(join(repo, '.husky'))
  writeFileSync(join(repo, '.husky/pre-commit'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  git('config', 'core.hooksPath', '.husky')
  git('add', '-A')
  git('commit', '-q', '-m', 'initial')
  db = getDatabase(':memory:')
  db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'test', ?, 0, 0)`).run(repo)
  db.prepare(`INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES ('t', 'p', 'My task', '', 'pending', 0, 0)`).run()
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES ('run-1', 't', 'pending')`).run()
})
afterEach(() => {
  if (!works) return
  vi.unstubAllEnvs()
  db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

async function run(pipeline: PipelineStep[] | Pipeline): Promise<{ status: string; error: string | null; said: string }> {
  const config: ShopfloorConfig = {
    version: 1,
    project: { name: 'test', max_worktrees: 1, output: { mode: 'branch' } },
    pipelines: { default: Array.isArray(pipeline) ? { steps: pipeline } : pipeline },
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  }
  await executePipeline({ db, globalDb: db, win: { webContents: { send } } as never, projectId: 'p', projectPath: repo, taskId: 't', runId: 'run-1', config, pipelineName: 'default' }).catch(() => undefined)
  const said = send.mock.calls.map(([, message]) => (message as { content?: string }).content ?? '').join('\n')
  return { ...(db.prepare('SELECT status, error FROM runs').get() as { status: string; error: string | null }), said }
}

const work: PipelineStep = { type: 'invoke-model', name: 'agent', model: 'ollama/x', run_space: true, mcp_servers: ['shopfloor-terminal'] }
const pushed = (): string => git('ls-remote', '--heads', 'origin')
/** The pushed work, whose branch is gone from the project by then. */
function branchOnOrigin(): string {
  const name = pushed().split('refs/heads/')[1]
  git('fetch', '-q', 'origin', name)
  return 'FETCH_HEAD'
}

describe('an agent step in the run space', () => {
  it('runs commands with the limits, shows what was blocked, and can’t have others do things outside for it', async () => {
    const outside = join(root, 'outside.txt')
    let answers: string[] = []
    agent.turn = async (command, tools) => {
      expect(tools).toEqual(['run_command'])
      answers = [
        await command('node -e "require(\'fs\').writeFileSync(\'made.txt\', \'made\')" && echo done'),
        await command(`echo no> "${outside}"`),
        await command('exit 3'),
        // Its git data, a hook that git would run outside, and settings of the next agent
        await command('echo gitdir: /elsewhere > .git'),
        await command('mkdir -p .claude && echo {} > .claude/settings.json'),
        await command(process.platform === 'win32' ? 'echo exit 1 > .husky\\pre-commit' : `printf '#!/bin/sh\\necho escaped > ${outside}\\n' > .husky/pre-commit`)
      ]
      return 'Finished.'
    }
    const { status, error, said } = await run([work])

    expect({ status, error }).toEqual({ status: 'success', error: null })
    expect(answers[0]).toMatch(/^Ended with code 0\. (It tried nothing|No attempts) outside its limits( were recorded)?\n\nIt printed:\ndone/)
    expect(answers[2]).toContain('Ended with code 3')
    if (process.platform !== 'win32') {
      expect(answers[1]).toContain(`- ${outside}`)
      expect(answers[1]).toContain('Only a person can allow more')
      expect(said).toContain(`- ${outside}`)
    }
    expect(existsSync(outside)).toBe(false)
    expect(said).toContain('(git hooks). They did not run')

    const branch = branchOnOrigin()
    expect(git('show', `${branch}:made.txt`)).toBe('made')
    expect(git('diff', '--name-only', 'main', branch).split('\n').sort()).toEqual(['.husky/pre-commit', 'made.txt'])
    const uses = getWaveSteps(db, 'run-1')[0].toolUses ?? []
    expect(uses.map((use) => use.result?.passed)).toEqual([true, false, false, false, false, true])
  }, 120_000)

  it('keeps its changes on this computer when a check fails after it', async () => {
    agent.turn = async (command) => command('echo broken > made.txt')
    const { status, error } = await run([work, { type: 'run-tests', name: 'check', command: 'node -e "process.exit(1)"', run_space: true }])

    expect(status).toBe('failed')
    expect(error).toContain('exited with code 1')
    expect(pushed()).toBe('')
  }, 120_000)
})

it('gives a command in the run space the items of its step, and none of the person’s keys', async () => {
  vi.stubEnv('SOME_API_KEY', 'sk-very-secret')
  writeFileSync(
    join(repo, 'check.cjs'),
    `const fs = require('fs')
const { in: items } = JSON.parse(fs.readFileSync(process.env.SHOPFLOOR_INPUT_ITEMS_PATH, 'utf8'))
fs.writeFileSync(process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH, JSON.stringify({ out: [{ type: 'text', value: 'got ' + items.find((i) => i.type === 'text').value }] }))
fs.writeFileSync('seen.json', JSON.stringify({ key: process.env.SOME_API_KEY ?? null }))
`
  )
  git('add', '-A')
  git('commit', '-q', '-m', 'check')
  const port = (id: string) => ({ id, type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true })
  const node = (id: string, step: PipelineStep) => ({ id, name: id, step, inputPorts: [port('in')], outputPorts: [port('out')], rules: [] })
  const { status, error } = await run({
    steps: [],
    nodes: [
      node('first', { type: 'run-shell', name: 'first', command: 'echo a word', run_space: true }),
      node('second', { type: 'run-shell', name: 'second', command: 'node check.cjs', run_space: true }),
      node('third', { type: 'run-shell', name: 'third', command: `node -e "require('fs').copyFileSync(process.env.SHOPFLOOR_INPUT_ITEMS_PATH, 'third.json')"` })
    ],
    edges: ['first', 'second'].map((id, i) => ({ id, sourceNodeId: id, sourcePortId: 'out', targetNodeId: ['second', 'third'][i], targetPortId: 'in' })),
    entryPoints: []
  })

  expect({ status, error }).toEqual({ status: 'success', error: null })
  const branch = branchOnOrigin()
  expect(JSON.parse(git('show', `${branch}:seen.json`))).toEqual({ key: null })
  expect(git('show', `${branch}:third.json`)).toContain('got a word')
  expect(git('ls-tree', '-r', '--name-only', branch)).not.toContain('step-outputs')
}, 120_000)

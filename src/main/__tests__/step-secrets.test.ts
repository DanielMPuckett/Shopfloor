import { execFileSync } from 'child_process'
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import type { Pipeline, PipelineStep, ShopfloorConfig } from '../../shared/pipeline-types'
import type { InvokeModelStep, RunContext } from '../../shared/provider-types'
import { pipelineProblems } from '../../shared/pipeline-graph'
import { getDatabase } from '../db/database'
import { getWaveSteps } from '../game/wave-service'
import { executePipeline, resolveGate } from '../pipeline/runner'
import { spaceSystem } from '../run-space/system'
import { buildCommand } from '../testing/build-command'
import { Vault } from '../vault/vault'
import { parseStep } from '../yaml/parser'

// Steps that get a secret, with a real vault, git and command. Everything that a
// run leaves behind is searched for the value.

const { program, prompts, current } = vi.hoisted(() => {
  const vaults: { vault?: unknown } = {}
  return { program: { path: '' }, prompts: new Array<string>(), current: vaults }
})
vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../vault/app-vault', () => ({ appVault: () => current.vault }))
vi.mock('../vault/crypto', async (load) => {
  const real = await load<typeof import('../vault/crypto')>()
  return { ...real, newPasswordWork: async () => ({ ...(await real.newPasswordWork()), passes: 1, memoryBytes: 8 * 1024 * 1024 }) }
})
vi.mock('../tools/shopfloor-command', () => ({
  shopfloorProgram: () => ({ command: process.execPath, args: [program.path], env: {} }),
  withShopfloorCommand: (env: NodeJS.ProcessEnv) => env
}))
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: () => ({
      name: 'ollama',
      async *execute(step: InvokeModelStep, { mcpTools: _, signal: __, ...context }: RunContext) {
        prompts.push(JSON.stringify([step, context, process.env]))
        yield { type: 'token' as const, content: 'Fine.', timestamp: 0 }
      }
    })
  }
}))

const PASSWORD = 'correct horse battery'
const VALUE = 'hunter2-über&secret'
let root: string
let repo: string
let db: Database.Database
let vault: Vault
let answers: Array<'approve' | 'reject' | (() => void)>
const asked: Array<{ kind: string; prompt: string }> = []
const send = vi.fn()
const git = (...args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

beforeAll(async () => {
  program.path = await buildCommand()
})
afterAll(() => rmSync(program.path, { force: true }))

beforeEach(async () => {
  send.mockReset()
  asked.length = 0
  prompts.length = 0
  answers = []
  send.mockImplementation((channel: string, gate: { runId: string; stepName: string; kind: string; prompt: string }) => {
    if (channel !== IPC_CHANNELS.RUN_GATE_PENDING) return
    asked.push({ kind: gate.kind, prompt: gate.prompt })
    const answer = answers.shift() ?? 'reject'
    setTimeout(() => (typeof answer === 'string' ? resolveGate(gate.runId, gate.stepName, answer) : answer()), 0)
  })
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'step-secrets-')))
  repo = join(root, 'repo')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git('config', 'user.email', 'test@shopfloor.test')
  git('config', 'user.name', 'Shopfloor Test')
  execFileSync('git', ['init', '-q', '--bare', join(root, 'origin.git')])
  git('remote', 'add', 'origin', join(root, 'origin.git'))
  writeFileSync(join(repo, 'shopfloor.yaml'), 'version: 1\n')
  writeFileSync(join(repo, '.gitignore'), '.env\n')
  writeFileSync(join(repo, 'use.js'), `const { DEPLOY_KEY: key = 'nothing', DB_USER: user } = process.env
console.log('length', key.length, 'for', user)
process.stdout.write('the key is ' + key.slice(0, 5)); setTimeout(() => { process.stdout.write(key.slice(5) + '!\\n'); console.error('oops', Buffer.from('me:' + key).toString('base64')) }, 50)
if (process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH) require('fs').writeFileSync(process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH, JSON.stringify({ out: [{ type: 'text', value: 'made with ' + key }] }))
`)
  git('add', '-A')
  git('commit', '-q', '-m', 'initial')
  db = getDatabase(':memory:')
  db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'test', ?, 0, 0)`).run(repo)
  db.prepare(`INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES ('t', 'p', 'My task', '', 'pending', 0, 0)`).run()
  vault = new Vault({ problem: async () => null, keep: async (text) => text, giveBack: async (text) => text }, undefined, join(root, 'home', 'vault.json'))
  current.vault = vault
  await vault.create(PASSWORD)
  await vault.add({ name: 'deploy-key', kind: 'key', fields: { value: VALUE } })
  await vault.add({ name: 'database', kind: 'login', fields: { username: 'ada', password: 'another-password' } })
})
afterEach(() => {
  vault.lock()
  db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

let count = 0
async function run(steps: PipelineStep[], name = 'default'): Promise<{ status: string; error: string | null; said: string }> {
  const runId = `run-${++count}`
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, 't', 'pending')`).run(runId)
  const port = (id: string) => ({ id, type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true })
  const pipeline: Pipeline = {
    steps: [],
    nodes: steps.map((step) => ({ id: step.name, name: step.name, step, inputPorts: [port('in')], outputPorts: [port('out')], rules: [] })),
    edges: steps.slice(1).map((step, i) => ({ id: step.name, sourceNodeId: steps[i].name, sourcePortId: 'out', targetNodeId: step.name, targetPortId: 'in' })),
    entryPoints: []
  }
  const config: ShopfloorConfig = {
    version: 1,
    project: { name: 'test', max_worktrees: 1, output: { mode: 'branch' } },
    pipelines: { default: pipeline, [name]: pipeline },
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  }
  await executePipeline({ db, globalDb: db, win: { webContents: { send } } as never, projectId: 'p', projectPath: repo, taskId: 't', runId, config, pipelineName: name }).catch(() => undefined)
  const said = db.prepare('SELECT content FROM agent_messages WHERE run_id = ?').all(runId).map((row) => (row as { content: string }).content).join('\n')
  return { ...(db.prepare('SELECT status, error FROM runs WHERE id = ?').get(runId) as { status: string; error: string | null }), said }
}

/** Every place that could hold the value: files, what git keeps, the database, the screen and the model. */
function placesWithValue(value = VALUE): string[] {
  const forms = [value, Buffer.from(value).toString('base64').slice(0, -3), encodeURIComponent(value)].map((form) => Buffer.from(form))
  const has = (bytes: Buffer): boolean => forms.some((form) => bytes.includes(form))
  const found: string[] = []
  const look = (folder: string): void => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name)
      if (statSync(path).isDirectory()) look(path)
      else if (has(readFileSync(path))) found.push(path)
    }
  }
  look(root)
  for (const dir of [repo, join(root, 'origin.git')]) {
    // Packed files don't show their text
    const commits = execFileSync('git', ['-C', dir, 'log', '--all', '-p'], { maxBuffer: 1e8 })
    if (has(commits)) found.push(`commits of ${dir}`)
  }
  if (has(db.serialize())) found.push('database')
  if (has(Buffer.from(JSON.stringify(send.mock.calls)))) found.push('screen')
  if (has(Buffer.from(prompts.join('\n')))) found.push('model')
  return found
}

const deploy: PipelineStep = { type: 'run-shell', name: 'deploy', command: 'node use.js', secrets: { DEPLOY_KEY: 'deploy-key', DB_USER: 'database/username' } }
const agent: PipelineStep = { type: 'invoke-model', name: 'agent', model: 'ollama/x' }

describe('a step that names a secret', () => {
  it('gets it, and its value is nowhere else', async () => {
    answers = ['approve']
    const { status, error, said } = await run([{ type: 'run-shell', name: 'before', command: 'node use.js' }, deploy, agent, { type: 'custom', name: 'after', exec: 'node use.js' }])

    expect({ status, error }).toEqual({ status: 'success', error: null })
    expect(said).toContain(`length ${VALUE.length} for ada`)
    expect(said).toContain('the key is [secret: deploy-key]!')
    expect(said).toMatch(/oops .*\[secret: deploy-key\]/)
    expect(said.match(/length 7 for undefined/g)).toHaveLength(2)
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('made with [secret: deploy-key]')
    expect(placesWithValue()).toEqual([])
    // The search does find things
    expect(placesWithValue('length 7')).toContain('database')
  }, 60_000)

  it('asks a person the first time in a pipeline, and again when the command changes', async () => {
    answers = ['approve']
    expect((await run([deploy])).status).toBe('success')
    expect(asked).toEqual([{ kind: 'secret-use', prompt: expect.stringContaining('deploy-key, database/username') as string }])
    expect(asked[0].prompt).toContain('node use.js')
    expect((await run([deploy])).status).toBe('success')
    expect(asked).toHaveLength(1)

    for (const [steps, name] of [[[deploy], 'other'], [[{ ...deploy, command: 'node use.js again' }], 'default']] as const) {
      const { status, error, said } = await run([...steps], name)
      expect(status).toBe('failed')
      expect(error).toContain('A person did not let "deploy" use the vault')
      expect(said).not.toContain('length')
    }
    expect(asked).toHaveLength(3)
  }, 60_000)

  it('waits while the vault is locked, and goes on when it is opened', async () => {
    answers = ['approve']
    await run([deploy])
    vault.lock()
    // Going on without opening it asks again
    answers = ['approve', () => void vault.unlock(PASSWORD)]
    const { status, error } = await run([deploy])
    expect({ status, error }).toEqual({ status: 'success', error: null })
    expect(asked.map(({ kind }) => kind)).toEqual(['secret-use', 'vault-locked', 'vault-locked'])
  }, 60_000)

  it('fails when it writes the value to a file or commits it, and takes it out again', async () => {
    const step = (command: string): PipelineStep => ({ ...deploy, command })
    writeFileSync(join(repo, 'leak.js'), `const fs = require('fs'); const { execSync } = require('child_process')
for (const name of ['.env', 'sent.txt']) fs.writeFileSync(name, 'KEY=' + process.env.DEPLOY_KEY + '\\nmore')
if (process.argv[2] === 'commit') { execSync('git add -A'); execSync('git commit -q --no-verify -m leak') }
process.exit(Number(process.argv[3] ?? 0))`)
    git('add', '-A')
    git('commit', '-q', '-m', 'leak')
    for (const command of ['node leak.js', 'node leak.js commit', 'node leak.js commit 3']) {
      answers = ['approve']
      const { status, error } = await run([step(command)])
      expect(status).toBe('failed')
      expect(error).toMatch(/wrote a secret to .*sent\.txt/)
      expect(error).toContain('.env')
      expect(placesWithValue()).toEqual([])
    }
  }, 60_000)

  it('gets it in the run space too, whose record doesn’t have it', async (test) => {
    if (process.platform === 'win32' || (await (await spaceSystem()).problem()) != null) return test.skip()
    answers = ['approve']
    const { status, error, said } = await run([{ ...deploy, run_space: true }])
    expect({ status, error }).toEqual({ status: 'success', error: null })
    expect(said).toContain('the key is [secret: deploy-key]!')
    expect(placesWithValue()).toEqual([])
  }, 60_000)

  it('says what is wrong before it starts', async () => {
    for (const [step, problem] of [
      [{ ...deploy, secrets: { A: 'nope' } }, 'The vault has no secret "nope"'],
      [{ ...deploy, secrets: { A: 'deploy-key/user' } }, 'has no "user"'],
      [{ ...deploy, secrets: { PATH: 'deploy-key' } }, 'PATH is taken'],
      [{ ...agent, secrets: { A: 'deploy-key' } }, 'An agent never gets a secret']
    ] as Array<[PipelineStep, string]>) {
      const { status, error, said } = await run([step])
      expect(status).toBe('failed')
      expect(error).toContain(problem)
      expect(said).not.toContain('length')
    }
    expect(asked).toEqual([])
    const step = parseStep({ ...agent, secrets: { A: 'deploy-key' } })
    expect([...pipelineProblems({ steps: [step] }, []).values()].flat()).toContain('An agent never gets a secret. Give it to a step that runs a command')
  }, 60_000)
})

describe('check-refs', () => {
  const check: PipelineStep = { type: 'custom', name: 'check', exec: 'shopfloor tool password-and-secrets-vault check-refs' }
  // Stands in for the command on the PATH
  const step = (): PipelineStep => ({ ...check })
  beforeEach(() => {
    const bin = mkdtempSync(join(tmpdir(), 'bin-'))
    writeFileSync(join(bin, 'shopfloor'), `#!/bin/sh\nexec "${process.execPath}" "${program.path}" "$@"\n`, { mode: 0o755 })
    writeFileSync(join(bin, 'shopfloor.cmd'), `@"${process.execPath}" "${program.path}" %*\r\n`)
    vi.stubEnv('PATH', `${bin}${process.platform === 'win32' ? ';' : ':'}${process.env['PATH'] ?? ''}`)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('passes when every named secret is there', async () => {
    answers = ['approve']
    const { status, error } = await run([deploy, step()])
    expect({ status, error }).toEqual({ status: 'success', error: null })
    const steps = getWaveSteps(db, `run-${count}`)
    expect(steps[1].result).toMatchObject({ passed: true, summary: 'Secrets checked: 2' })
  }, 60_000)

  it('fails when one is missing, or its value is in the log', async () => {
    const missing = await run([{ type: 'run-shell', name: 'later', command: 'echo later' }, step(), { ...deploy, secrets: { A: 'gone' } }])
    expect(missing.error).toContain('Secrets with a problem: 1 of 1')
    expect(missing.said).toContain('The vault has no secret "gone"')

    const shown = await run([{ type: 'run-shell', name: 'printed', command: 'echo another-password' }, step(), { ...deploy, secrets: { A: 'database' } }])
    expect(shown.error).toContain('Secrets with a problem: 1 of 1')
    expect(shown.said).toContain('its value is in the log of this run')
  }, 60_000)

  it('can’t be done by hand', () => {
    expect(() => execFileSync(process.execPath, [program.path, 'tool', 'password-and-secrets-vault', 'check-refs'], { stdio: 'pipe', encoding: 'utf8' })).toThrow(expect.objectContaining({ stderr: expect.stringContaining('Only the Shopfloor app opens the vault') as string }) as Error)
  })
})

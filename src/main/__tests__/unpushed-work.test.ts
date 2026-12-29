import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { execFileSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { executePipeline } from '../pipeline/runner'
import type { Pipeline, PipelineStep, ShopfloorConfig } from '../../shared/pipeline-types'

// ---------------------------------------------------------------------------
// Runs the real pipeline, worktree and branch code against a real git
// repository: a run's work must still exist after the run cleans up.
// ---------------------------------------------------------------------------

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

const WRITE_FILE = `node -e "require('fs').writeFileSync('result.txt', 'work')"`

let root: string
let repo: string
let db: Database.Database
let runId: string
const win = { webContents: { send: vi.fn() } }

function git(...args: string[]): string {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'shopfloor-unpushed-'))
  repo = join(root, 'repo')
  execFileSync('git', ['init', '-q', repo])
  git('config', 'user.email', 'test@shopfloor.test')
  git('config', 'user.name', 'Shopfloor Test')
  git('commit', '-q', '--allow-empty', '-m', 'initial')

  db = getDatabase(':memory:')
  runId = crypto.randomUUID()
  db.prepare(
    `INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'test', ?, 0, 0)`
  ).run(repo)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES ('t', 'p', 'My task', '', 'pending', 0, 0)`
  ).run()
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, 't', 'pending')`).run(runId)
})

afterEach(() => {
  db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

async function run(
  mode: 'local' | 'branch' | 'pr',
  work: string | PipelineStep[] = WRITE_FILE,
  others: Record<string, Pipeline> = {}
): Promise<{ branch: string; worktree: string }> {
  const steps: PipelineStep[] = typeof work === 'string' ? [{ type: 'run-shell', name: 'work', command: work }] : work
  const config: ShopfloorConfig = {
    version: 1,
    project: { name: 'test', max_worktrees: 1, output: { mode } },
    pipelines: { ...others, default: { steps } },
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } },
    integrations: { github: { repo: 'owner/repo' } }
  }
  await executePipeline({
    db, globalDb: db, win: win as never, projectId: 'p', projectPath: repo, taskId: 't', runId, config, pipelineName: 'default'
  })
  return {
    branch: `shopfloor/run-${runId.slice(0, 8)}`,
    worktree: join(repo, '.shopfloor', 'worktrees', runId)
  }
}

function runRow(): { status: string; branch_name: string | null; error: string | null } {
  return db.prepare('SELECT status, branch_name, error FROM runs WHERE id = ?').get(runId) as ReturnType<typeof runRow>
}

describe('work that was not pushed', () => {
  it.each([
    ['local output', 'local'],
    ['a failed push in branch mode', 'branch'],
    ['a failed push in pr mode', 'pr']
  ] as const)('is kept on its branch after %s', async (_name, mode) => {
    // Nothing is configured as `origin` target that exists, so a push fails.
    git('remote', 'add', 'origin', join(root, 'missing.git'))

    const { branch, worktree } = await run(mode)

    expect(git('show', `${branch}:result.txt`)).toBe('work')
    expect(existsSync(worktree)).toBe(false)
    expect(runRow()).toEqual({ status: 'success', branch_name: branch, error: null })
  })

  it.each([
    ['a detached HEAD', 'git checkout -q --detach'],
    ['another branch', 'git checkout -q -b other']
  ])('is kept when a step leaves the worktree on %s', async (_name, checkout) => {
    const { branch } = await run('local', `${checkout} && ${WRITE_FILE}`)

    expect(git('show', `${branch}:result.txt`)).toBe('work')
    expect(runRow()).toEqual({ status: 'success', branch_name: branch, error: null })
  })

  it('leaves no branch behind when the run changed nothing', async () => {
    const { branch } = await run('local', 'node -e ""')

    expect(git('branch', '--list', branch)).toBe('')
    expect(runRow()).toMatchObject({ status: 'success', branch_name: null })
  })

  it('leaves the worktree in place, and says where, when the work cannot be committed', async () => {
    const hook = join(repo, '.git', 'hooks', 'pre-commit')
    writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })

    const { worktree } = await run('local')

    expect(readFileSync(join(worktree, 'result.txt'), 'utf8')).toBe('work')
    expect(runRow().status).toBe('success')
    expect(runRow().error).toContain(worktree)
  })

  it('still removes the local branch once it has been pushed', async () => {
    execFileSync('git', ['init', '-q', '--bare', join(root, 'origin.git')])
    git('remote', 'add', 'origin', join(root, 'origin.git'))

    const { branch } = await run('branch')

    expect(git('branch', '--list', branch)).toBe('')
    expect(git('ls-remote', '--heads', 'origin', branch)).toContain(branch)
  })
})

describe('work in a Git repository inside the project', () => {
  const COMMIT = 'git -c user.name=a -c user.email=a@a commit -q'
  /** A step that makes a commit in `folder`, which already is a repository. */
  const commitIn = (folder: string): string => `cd ${folder} && ${WRITE_FILE} && git add -A && ${COMMIT} -m nested`

  function addSubmodule(): void {
    const lib = join(root, 'lib')
    execFileSync('git', ['init', '-q', lib])
    writeFileSync(join(lib, 'lib.txt'), 'lib')
    execFileSync('git', ['-C', lib, 'add', '.'])
    execFileSync('git', ['-C', lib, '-c', 'user.name=a', '-c', 'user.email=a@a', 'commit', '-q', '-m', 'lib'])
    git('-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'vendor/lib')
    git('commit', '-q', '-m', 'add lib')
  }
  const GET_SUBMODULE = 'git -c protocol.file.allow=always submodule update -q --init'

  it('is kept, and the person is told where, also in a folder that git ignores', async () => {
    writeFileSync(join(repo, '.gitignore'), 'tools/\n')
    git('add', '.gitignore')
    git('commit', '-q', '-m', 'ignore')
    const { worktree } = await run('local', `git init -q tools/mine && ${commitIn('tools/mine')}`)

    const nested = join(worktree, 'tools', 'mine')
    expect(execFileSync('git', ['-C', nested, 'show', 'HEAD:result.txt'], { encoding: 'utf8' })).toBe('work')
    expect(runRow().status).toBe('success')
    expect(runRow().error).toContain(nested)
    expect(db.prepare('SELECT no_changes FROM runs WHERE id = ?').get(runId)).toEqual({ no_changes: 0 })
  })

  it('is kept in a submodule', async () => {
    addSubmodule()
    const { worktree } = await run('local', `${GET_SUBMODULE} && ${commitIn('vendor/lib')}`)

    const nested = join(worktree, 'vendor', 'lib')
    expect(execFileSync('git', ['-C', nested, 'show', 'HEAD:result.txt'], { encoding: 'utf8' })).toBe('work')
    expect(runRow().error).toContain(nested)
  })

  it('is kept when the run fails', async () => {
    addSubmodule()
    const { worktree } = await run('local', `${GET_SUBMODULE} && ${commitIn('vendor/lib')} && exit 1`)

    expect(existsSync(join(worktree, 'vendor', 'lib', 'result.txt'))).toBe(true)
    expect(runRow().status).toBe('failed')
    expect(runRow().error).toContain(join(worktree, 'vendor', 'lib'))
  })

  it('is not mistaken for a submodule or clone that was only used', async () => {
    addSubmodule()
    const clone = `git clone -q --depth 1 "${pathToFileURL(join(root, 'lib')).href}" tools`
    const { worktree } = await run('local', `${GET_SUBMODULE} && ${clone} && ${WRITE_FILE}`)

    expect(existsSync(worktree)).toBe(false)
    expect(runRow()).toMatchObject({ status: 'success', error: null })
  })
})

describe('items that are still being worked on when the last step ends', () => {
  /** Writes `<item>.txt` after a while. */
  const work = `node -e "const fs = require('fs'); const item = JSON.parse(fs.readFileSync(process.env.SHOPFLOOR_INPUT_ITEMS_PATH, 'utf8')).in[0].value; fs.writeFileSync('started-' + item, ''); setTimeout(() => fs.writeFileSync(item + '.txt', 'work'), 1500)"`
  const list = `node -e "require('fs').writeFileSync(process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH, JSON.stringify({ out: [{ value: 'one' }, { value: 'two' }] }))"`
  const start = (last: string): Promise<{ branch: string; worktree: string }> =>
    run('local', [
      { type: 'custom', name: 'list', exec: list },
      { type: 'per-item', name: 'each', subPipelineName: 'sub', waitForAll: false },
      { type: 'run-shell', name: 'last', command: last }
    ], { sub: { steps: [{ type: 'custom', name: 'work', exec: work }] } })
  const said = (): string =>
    (db.prepare("SELECT content FROM agent_messages WHERE step_name = 'each'").all() as Array<{ content: string }>).map((m) => m.content).join('\n')

  it('finish, and their work is on the branch', async () => {
    const { branch } = await start('node -e ""')
    expect(git('show', `${branch}:one.txt`)).toBe('work')
    expect(git('show', `${branch}:two.txt`)).toBe('work')
    expect(said()).toContain('"each" is still working on: one, two')
    expect(runRow().status).toBe('success')
  })

  it('are stopped when the run fails, and what they made so far is kept', async () => {
    const waits = `node -e "const fs = require('fs'); setInterval(() => { if (fs.existsSync('started-one') && fs.existsSync('started-two')) process.exit(1) }, 20)"`
    const { branch, worktree } = await start(waits)
    expect(runRow().status).toBe('failed')
    expect(git('ls-tree', '--name-only', branch).split('\n')).toEqual(expect.arrayContaining(['started-one', 'started-two']))
    expect(git('ls-tree', '--name-only', branch)).not.toContain('one.txt')
    expect(existsSync(worktree)).toBe(false)
  })
})

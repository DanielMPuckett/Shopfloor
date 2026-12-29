import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import type { InvokeModelStep, PipelineStep, ShopfloorConfig } from '../../shared/pipeline-types'
import type { RunContext } from '../../shared/provider-types'

// How a run ends and what is left of its work: with real git, real worktrees
// and real commands. Only the model is a stand-in.

const { mockExecute } = vi.hoisted(() => ({ mockExecute: vi.fn() }))

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../providers/registry', () => ({
  providerRegistry: { get: vi.fn(() => ({ name: 'anthropic', execute: mockExecute })) }
}))

import { getDatabase } from '../db/database'
import { copyLibraryItemIntoProject, createLibraryItem, updateLocalCopy } from '../library/library-service'
import { checkOutRunWork, deleteUnfinishedWork, listRunFiles } from '../output/unfinished-work'
import { executePipeline, resolveGate, stopRun } from '../pipeline/runner'

let project: string
let db: Database.Database
let send: ReturnType<typeof vi.fn>
const runId = 'aaaaaaaa-1111-2222-3333-444444444444'
const branch = 'shopfloor/run-aaaaaaaa'

const git = (...args: string[]): string => execFileSync('git', ['-C', project, ...args], { encoding: 'utf8' }).trim()

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'shopfloor-outcomes-'))
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  writeFileSync(join(project, 'readme.txt'), 'start\n')
  writeFileSync(join(project, '.gitignore'), '.shopfloor/\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'start')

  db = getDatabase(':memory:')
  db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'P', ?, 0, 0)`).run(project)
  db.prepare(`INSERT INTO tasks (id, project_id, title, status, created_at, updated_at) VALUES ('t', 'p', 'My task', 'open', 0, 0)`).run()
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, 't', 'queued')`).run(runId)
  send = vi.fn()
  mockExecute.mockReset()
})

afterEach(() => {
  db.close()
  rmSync(project, { recursive: true, force: true, maxRetries: 5 })
})

function start(steps: PipelineStep[], extra: { isEvaluation?: boolean; uncommitted?: boolean } = {}, mode = 'local'): Promise<void> {
  const config = {
    version: 1,
    project: { name: 'P', max_worktrees: 2, output: { mode } },
    pipelines: { default: { steps } },
    environment: { ports: [] },
    improvement_loop: { dimensions: [], triggers: { manual: true } }
  } as unknown as ShopfloorConfig
  return executePipeline({
    db,
    globalDb: db,
    win: { webContents: { send } } as unknown as BrowserWindow,
    projectId: 'p',
    projectPath: project,
    taskId: 't',
    runId,
    config,
    pipelineName: 'default',
    ...extra
  })
}

const shell = (command: string): PipelineStep => ({ type: 'run-shell', name: 'shell', command })
const agent: PipelineStep = { type: 'invoke-model', name: 'agent', model: 'anthropic/x' }
const row = (): { status: string; error: string | null; stopped: number; no_changes: number; branch_name: string | null } =>
  db.prepare('SELECT status, error, stopped, no_changes, branch_name FROM runs WHERE id = ?').get(runId) as never
const sent = (channel: string): Record<string, unknown> | undefined =>
  send.mock.calls.find(([name]) => name === channel)?.[1]
const worktree = (): string => join(project, '.shopfloor', 'worktrees', runId)
const onBranch = (file: string): string => git('show', `${branch}:${file}`)
const branchExists = (): boolean => git('branch', '--list', branch) !== ''

describe('a run on files that are not committed', () => {
  beforeEach(() => {
    writeFileSync(join(project, 'readme.txt'), 'edited\n')
    writeFileSync(join(project, 'new.txt'), 'new\n')
    writeFileSync(join(project, 'staged.txt'), 'staged\n')
    git('add', 'staged.txt')
    // As in every project that has been open in the app.
    mkdirSync(join(project, '.shopfloor'))
    writeFileSync(join(project, '.shopfloor', 'state.db'), '')
  })

  it('works on them, and leaves the project as it was', async () => {
    const before = [git('status', '--porcelain'), git('rev-parse', 'HEAD')]
    await start([shell(process.platform === 'win32' ? 'type readme.txt new.txt staged.txt > seen.txt' : 'cat readme.txt new.txt staged.txt > seen.txt')], {
      uncommitted: true
    })
    expect(row()).toMatchObject({ status: 'success', error: null, no_changes: 0 })
    for (const text of ['edited', 'new', 'staged']) expect(onBranch('seen.txt')).toContain(text)
    expect([git('status', '--porcelain'), git('rev-parse', 'HEAD')]).toEqual(before)
  })

  it('leaves out Shopfloor’s own folder where git does not ignore it', async () => {
    writeFileSync(join(project, '.gitignore'), '')
    await start([shell('echo made > made.txt')], { uncommitted: true })
    expect(git('ls-tree', '-r', '--name-only', branch).split('\n')).toEqual([
      '.gitignore',
      'made.txt',
      'new.txt',
      'readme.txt',
      'staged.txt'
    ])
  })

  it('leaves no branch when it changed nothing', async () => {
    await start([shell('echo hello')], { uncommitted: true })
    expect(row()).toMatchObject({ status: 'success', no_changes: 1 })
    expect(branchExists()).toBe(false)
  })

  it('never pushes them', async () => {
    const origin = `${project}-origin`
    git('init', '-q', '--bare', origin)
    git('remote', 'add', 'origin', origin)
    try {
      await start([shell('echo made > made.txt')], { uncommitted: true }, 'branch')
      expect(row()).toMatchObject({ status: 'success', branch_name: branch })
      expect(git('ls-remote', 'origin')).toBe('')
    } finally {
      rmSync(origin, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  it('does not see them otherwise', async () => {
    await start([shell(process.platform === 'win32' ? 'if exist new.txt exit 1' : 'test ! -e new.txt')])
    expect(row().status).toBe('success')
  })
})

describe('a run that changed nothing', () => {
  it('is flagged, and leaves no branch behind', async () => {
    await start([shell('echo hello')])
    expect(row()).toMatchObject({ status: 'success', no_changes: 1, branch_name: null })
    expect(sent('run:completed')).toMatchObject({ noChanges: true })
    expect(branchExists()).toBe(false)
  })

  it('is not flagged when it changed a file', async () => {
    await start([shell('echo new > new.txt')])
    expect(row()).toMatchObject({ status: 'success', no_changes: 0, branch_name: branch })
    expect(onBranch('new.txt')).toBe('new')
  })

  it('is not flagged when a step already committed the change', async () => {
    await start([shell('echo new > new.txt && git add -A && git commit -q -m mine')])
    expect(row()).toMatchObject({ no_changes: 0, branch_name: branch })
    expect(onBranch('new.txt')).toBe('new')
  })
})

describe('library items on an agent step', () => {
  const step: PipelineStep = {
    ...agent,
    system_prompt: 'Only the login page.',
    library: [
      { kind: 'skill', name: 'Accessibility' },
      { kind: 'persona', name: 'Careful reviewer' }
    ]
  }

  it('reach the agent as the project has them, and the run says which', async () => {
    const globalDb = getDatabase(':memory:', 'global')
    const persona = createLibraryItem(globalDb, { kind: 'persona', name: 'Careful reviewer', content: 'You double-check.' })
    const skill = createLibraryItem(globalDb, { kind: 'skill', name: 'Accessibility', content: 'Label every control.' })
    copyLibraryItemIntoProject(globalDb, db, persona.id)
    updateLocalCopy(db, copyLibraryItemIntoProject(globalDb, db, skill.id).id, 'Label every control twice.')
    globalDb.close()
    mockExecute.mockImplementation(async function* () {
      yield { type: 'token', content: 'done' }
    })

    await start([step])

    expect(row().status).toBe('success')
    expect((mockExecute.mock.calls[0][0] as InvokeModelStep).system_prompt).toBe(
      'You double-check.\n\nOnly the login page.\n\n# Skill: Accessibility\n\nLabel every control twice.'
    )
    expect(sent('run:message')?.['content']).toBe(
      'Given to the agent: skill "Accessibility" version 1, changed in this project; persona "Careful reviewer" version 1'
    )
  })

  it('stop the step when the project has no copy, and are named', async () => {
    await start([step])
    expect(mockExecute).not.toHaveBeenCalled()
    expect(row().status).toBe('failed')
    expect(row().error).toContain('skill "Accessibility", persona "Careful reviewer"')
  })
})

describe('a pipeline with no steps', () => {
  it('fails, and says what to do', async () => {
    await start([])
    expect(row()).toMatchObject({ status: 'failed', error: expect.stringContaining('has no steps') })
    expect(existsSync(worktree())).toBe(false)
  })
})

describe('unfinished work', () => {
  it('of a failed run is kept on its branch', async () => {
    await start([shell('echo half > half.txt'), { ...shell('exit 3'), name: 'fails' }])
    expect(row()).toMatchObject({ status: 'failed', stopped: 0, branch_name: branch })
    expect(onBranch('half.txt')).toBe('half')
    expect(git('log', '-1', '--format=%s', branch)).toMatch(/^shopfloor \(unfinished\): My task/)
    expect(existsSync(worktree())).toBe(false)
    expect(git('status', '--porcelain')).toBe('')
  })

  it("is kept even when the project's commit hook refuses it", async () => {
    mkdirSync(join(project, '.git', 'hooks'), { recursive: true })
    writeFileSync(join(project, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    await start([shell('echo half > half.txt && exit 1')])
    expect(onBranch('half.txt')).toBe('half')
  })

  it('stays in its folder, named in the error, when it cannot be committed', async () => {
    await start([shell('echo half > half.txt && git config user.useConfigOnly true && git config --unset user.email && exit 1')])
    if (row().branch_name == null) {
      expect(row().error).toContain(worktree())
      expect(readFileSync(join(worktree(), 'half.txt'), 'utf8')).toContain('half')
    } else {
      // This computer has an address for git in its own settings.
      expect(onBranch('half.txt')).toBe('half')
    }
  })

  it('of a rejected run is kept', async () => {
    const running = start([shell('echo half > half.txt'), { type: 'human-gate', name: 'review' }])
    await vi.waitFor(() => expect(sent('run:gate-pending')).toBeDefined(), 5000)
    resolveGate(runId, 'review', 'reject')
    await running
    expect(row().status).toBe('failed')
    expect(onBranch('half.txt')).toBe('half')
  })

  it('leaves no branch when the failed run changed nothing', async () => {
    await start([shell('exit 1')])
    expect(row()).toMatchObject({ status: 'failed', branch_name: null })
    expect(branchExists()).toBe(false)
  })

  it('of an evaluation run is not kept', async () => {
    await start([shell('echo half > half.txt && exit 1')], { isEvaluation: true })
    expect(branchExists()).toBe(false)
  })
})

describe('kept work', () => {
  beforeEach(() => start([shell('echo half > half.txt && exit 1')]))

  it('can be opened in a folder again, twice', async () => {
    const folder = await checkOutRunWork(db, project, runId)
    expect(readFileSync(join(folder, 'half.txt'), 'utf8')).toContain('half')
    expect(await checkOutRunWork(db, project, runId)).toBe(folder)
  })

  it('can be deleted, also while its folder is open', async () => {
    const folder = await checkOutRunWork(db, project, runId)
    await deleteUnfinishedWork(db, project, runId)
    expect(existsSync(folder)).toBe(false)
    expect(branchExists()).toBe(false)
    expect(row().branch_name).toBeNull()
    await expect(deleteUnfinishedWork(db, project, runId)).rejects.toThrow('no saved work')
  })
})

describe('the work of a finished run', () => {
  it('can be opened, and is never deleted', async () => {
    await start([shell('echo new > new.txt')])
    expect(existsSync(join(project, 'new.txt'))).toBe(false)
    expect(readFileSync(join(await checkOutRunWork(db, project, runId), 'new.txt'), 'utf8')).toContain('new')
    await expect(deleteUnfinishedWork(db, project, runId)).rejects.toThrow('finished')
    expect(onBranch('new.txt')).toBe('new')
  })

  it('can be listed and opened when its branch was pushed and is not kept here', async () => {
    const origin = mkdtempSync(join(tmpdir(), 'shopfloor-origin-'))
    try {
      execFileSync('git', ['init', '-q', '--bare', origin])
      git('remote', 'add', 'origin', origin)
      // The page asks as soon as the run ends, while the local branch is being deleted.
      const asked: Array<ReturnType<typeof listRunFiles>> = []
      send.mockImplementation((channel: string) => {
        if (channel !== 'run:completed') return
        for (let i = 0; i < 5; i++) asked.push(listRunFiles(db, project, runId))
      })
      await start([shell('echo new > new.txt')], {}, 'branch')
      expect((await Promise.all(asked)).map((files) => files.length)).toEqual([1, 1, 1, 1, 1])
      expect(branchExists()).toBe(false)
      expect(await listRunFiles(db, project, runId)).toEqual([{ path: 'new.txt', change: 'added', empty: false }])
      expect(readFileSync(join(await checkOutRunWork(db, project, runId), 'new.txt'), 'utf8')).toContain('new')
    } finally {
      rmSync(origin, { recursive: true, force: true, maxRetries: 5 })
    }
  })

  it('is listed file by file, until the project has it', async () => {
    const script = join(project, '.shopfloor', 'work.cjs')
    mkdirSync(join(project, '.shopfloor'), { recursive: true })
    writeFileSync(
      script,
      `const fs = require('fs')
fs.mkdirSync('sub dir')
fs.writeFileSync('sub dir/héllo.txt', 'hi')
fs.writeFileSync('blank.txt', '')
fs.appendFileSync('readme.txt', 'more')
fs.rmSync('.gitignore')`
    )
    await start([shell(`${JSON.stringify(process.execPath)} ${JSON.stringify(script)}`)])
    // Later work in the project is not the run's.
    writeFileSync(join(project, 'later.txt'), 'later')
    git('add', 'later.txt')
    git('commit', '-q', '-m', 'later')

    expect(await listRunFiles(db, project, runId)).toEqual([
      { path: '.gitignore', change: 'deleted', empty: false },
      { path: 'blank.txt', change: 'added', empty: true },
      { path: 'readme.txt', change: 'changed', empty: false },
      { path: 'sub dir/héllo.txt', change: 'added', empty: false }
    ])
    git('merge', '-q', '--no-edit', branch)
    expect(await listRunFiles(db, project, runId)).toEqual([])
  })
})

describe('stopping a run', () => {
  const node = JSON.stringify(process.execPath)

  it('ends the command and everything it started, and keeps the work', async () => {
    const pidFile = join(project, 'pid.txt')
    const script = join(project, '.shopfloor', 'wait.cjs')
    mkdirSync(join(project, '.shopfloor'), { recursive: true })
    writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`)
    // The echo keeps the shell in between, so that it is not replaced by node.
    const running = start([shell(`echo half > half.txt && ${node} ${JSON.stringify(script)} && echo after`)])
    await vi.waitFor(() => expect(readFileSync(pidFile, 'utf8')).not.toBe(''), 10_000)
    const pid = Number(readFileSync(pidFile, 'utf8'))

    expect(stopRun(db, runId)).toBe(true)
    await running

    expect(row()).toMatchObject({ status: 'failed', error: 'You stopped this run.', branch_name: branch })
    expect(sent('run:failed')).toMatchObject({ stopped: true })
    expect(onBranch('half.txt')).toBe('half')
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), 5000)
    expect(stopRun(db, runId)).toBe(false)
  }, 20_000)

  it('ends the agent, even when the step goes on after errors', async () => {
    mockExecute.mockImplementation(async function* (_step: unknown, ctx: RunContext) {
      writeFileSync(join(ctx.worktreePath, 'half.txt'), 'half')
      yield { type: 'token', content: 'working', timestamp: 1 }
      await new Promise((_, reject) => ctx.signal?.addEventListener('abort', () => reject(new Error('ended'))))
    })
    const running = start([{ ...agent, continue_on_error: true }, shell('echo never > never.txt')])
    await vi.waitFor(() => expect(sent('run:message')).toBeDefined(), 5000)
    stopRun(db, runId)
    await running
    expect(row()).toMatchObject({ status: 'failed', stopped: 1, error: 'You stopped this run.' })
    expect(onBranch('half.txt')).toBe('half')
    expect(() => onBranch('never.txt')).toThrow()
  })

  it('closes a question the run is waiting on', async () => {
    const running = start([shell('echo half > half.txt'), { type: 'human-gate', name: 'review' }])
    await vi.waitFor(() => expect(sent('run:gate-pending')).toBeDefined(), 5000)
    stopRun(db, runId)
    await running
    expect(row()).toMatchObject({ status: 'failed', error: 'You stopped this run.' })
    expect(onBranch('half.txt')).toBe('half')
  })

  it('takes a run that has not started out of the queue', () => {
    expect(stopRun(db, runId)).toBe(true)
    expect(row()).toMatchObject({ status: 'failed', stopped: 1, error: 'You stopped this run before it started.' })
  })
})

describe('what the runner tells a provider', () => {
  it('lets it edit, and gives it only the tools its step attached', async () => {
    let seen: RunContext | undefined
    mockExecute.mockImplementation(async function* (_step: unknown, ctx: RunContext) {
      seen = ctx
      yield { type: 'token', content: 'ok', timestamp: 1 }
    })
    await start([agent])
    expect(seen).toMatchObject({ canEdit: true, worktreePath: worktree() })
    expect(seen?.mcpTools).toBeUndefined()
  })
})

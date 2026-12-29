import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { addRunToProject, listRunFiles } from '../output/unfinished-work'
import { getTask } from '../tasks/task-status'

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

const BRANCH = 'shopfloor/run-1'

let root: string
let repo: string
let db: Database.Database

const git = (...args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
const write = (file: string, text: string): void => writeFileSync(join(repo, file), text)
const read = (file: string): string => readFileSync(join(repo, file), 'utf8')
const add = (): Promise<string> => addRunToProject(db, repo, 'r')
function commit(file: string, text: string): void {
  write(file, text)
  git('add', file)
  git('commit', '-q', '-m', `change ${file}`)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'shopfloor-add-'))
  repo = join(root, 'repo')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git('config', 'user.email', 'test@shopfloor.test')
  git('config', 'user.name', 'Shopfloor Test')
  git('config', 'core.autocrlf', 'false')
  commit('shared.txt', 'one\n')
  commit('other.txt', 'one\n')
  git('checkout', '-q', '-b', BRANCH)
  commit('shared.txt', 'from the run\n')
  commit('new.txt', 'made by the run\n')
  git('checkout', '-q', 'main')

  db = getDatabase(':memory:')
  db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'test', ?, 0, 0)`).run(repo)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES ('t', 'p', 'Task', '', 'pending', 0, 0)`
  ).run()
  db.prepare(`INSERT INTO runs (id, task_id, status, branch_name, completed_at) VALUES ('r', 't', 'success', ?, 1)`).run(BRANCH)
})

afterEach(() => {
  db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

describe('adding the work of a run to the project', () => {
  it('puts the files in the project and the task in Done', async () => {
    expect(getTask(db, 't')?.stage).toBe('in-review')
    expect(await add()).toBe('main')
    expect(read('new.txt')).toBe('made by the run\n')
    expect(getTask(db, 't')?.stage).toBe('done')
    expect(await listRunFiles(db, repo, 'r')).toEqual([])
    expect(git('status', '--porcelain')).toBe('')
  })

  it('works when the project went on, also with settings that refuse a merge', async () => {
    commit('other.txt', 'two\n')
    git('config', 'merge.ff', 'only')
    await add()
    expect([read('other.txt'), read('new.txt')]).toEqual(['two\n', 'made by the run\n'])
  })

  it('leaves other changes that are not committed as they are', async () => {
    commit('mine.txt', 'one\n')
    write('mine.txt', 'not committed\n')
    write('untracked.txt', 'not committed\n')
    await add()
    expect([read('mine.txt'), read('untracked.txt'), read('new.txt')]).toEqual(['not committed\n', 'not committed\n', 'made by the run\n'])
    expect(git('diff', '--name-only')).toBe('mine.txt')
  })

  it.each([
    ['shared.txt', 'a changed file'],
    ['new.txt', 'a new file']
  ])('adds nothing when %s, %s, is not committed yet', async (file) => {
    write(file, 'mine\n')
    const before = git('rev-parse', 'HEAD')
    await expect(add()).rejects.toThrow(`You changed ${file} too`)
    expect(read(file)).toBe('mine\n')
    expect(git('rev-parse', 'HEAD')).toBe(before)
    expect(getTask(db, 't')?.stage).toBe('in-review')
  })

  it('adds nothing on a conflict, and keeps what is not committed', async () => {
    commit('shared.txt', 'mine\n')
    write('other.txt', 'not committed\n')
    await expect(add()).rejects.toThrow('Your project changed shared.txt in the same place')
    expect([read('shared.txt'), read('other.txt')]).toEqual(['mine\n', 'not committed\n'])
    expect(existsSync(join(repo, 'new.txt'))).toBe(false)
    expect(git('status', '--porcelain')).toBe('M other.txt')
  })

  it('keeps what is staged when git refuses to merge', async () => {
    commit('mine.txt', 'one\n')
    write('other.txt', 'staged\n')
    git('add', 'other.txt')
    await expect(add()).rejects.toThrow('Git could not add the work, so nothing changed.')
    expect(git('diff', '--cached', '--name-only')).toBe('other.txt')
    expect(read('other.txt')).toBe('staged\n')
  })

  it('leaves a merge that the person has started alone', async () => {
    git('checkout', '-q', '-b', 'side')
    commit('other.txt', 'side\n')
    git('checkout', '-q', 'main')
    commit('other.txt', 'main\n')
    expect(() => git('merge', 'side')).toThrow()
    await expect(add()).rejects.toThrow('in the middle of another merge')
    expect(git('diff', '--name-only', '--diff-filter=U')).toBe('other.txt')
  })

  it('refuses when no branch would hold the work, and for unfinished work', async () => {
    git('checkout', '-q', '--detach')
    await expect(add()).rejects.toThrow('not on a branch')
    db.prepare(`UPDATE runs SET status = 'failed'`).run()
    await expect(add()).rejects.toThrow('Only the work of a finished run')
  })
})

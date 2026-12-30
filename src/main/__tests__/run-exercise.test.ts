import { execFileSync } from 'child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '../db/database'
import { ensureProjectRow } from '../db/project-row'
import { getTotalXp, listExercises, openExercise, submitExercise } from '../game/run-exercise'
import { runDiff } from '../output/run-diff'
import { providerRegistry } from '../providers/registry'
import { openProjectDb } from '../worktree/check-runner'

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../providers/registry', () => ({ providerRegistry: { get: vi.fn() } }))

// Real git and real Node, with only the model replaced.
let dir: string
let globalDb: Database.Database
let project: { id: string; path: string }
const git = (...args: string[]): string => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()

let online: boolean
let asked: string[]
let answer: string | (() => string)
const ANSWER = {
  type: 'implement',
  title: 'Add two numbers',
  change: 'module.exports = (a, b) => a + b',
  startingCode: 'module.exports = (a, b) => { /* add them */ }',
  solution: 'module.exports = (a, b) => a + b',
  check: "if (require('./exercise.cjs')(1, 2) !== 3) throw new Error('1 and 2 should give 3')"
}

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'shopfloor-exercise-')))
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  writeFileSync(join(dir, 'add.js'), '// nothing yet\n')
  writeFileSync(join(dir, '.gitignore'), '.shopfloor\n')
  git('add', '.')
  git('commit', '-qm', 'start')
  git('checkout', '-qb', 'shopfloor/run-1')
  writeFileSync(join(dir, 'add.js'), 'module.exports = (a, b) => a + b\n')
  writeFileSync(join(dir, 'pnpm-lock.yaml'), 'long: list\n')
  git('add', '.')
  git('commit', '-qm', 'run')
  git('checkout', '-q', 'main')

  project = { id: 'p', path: dir }
  globalDb = getDatabase(':memory:', 'global')
  globalDb.prepare("INSERT INTO projects VALUES ('p', 'P', ?, 0, 0)").run(dir)
  const db = openProjectDb(dir)
  ensureProjectRow(db, { id: 'p', name: 'P', path: dir })
  db.exec(`INSERT INTO tasks (id, project_id, title, created_at, updated_at) VALUES ('t', 'p', 'T', 0, 0);
    INSERT INTO runs (id, task_id, status, branch_name) VALUES ('r', 't', 'success', 'shopfloor/run-1'), ('none', 't', 'success', NULL)`)

  asked = []
  answer = JSON.stringify(ANSWER)
  online = true
  vi.mocked(providerRegistry.get).mockReturnValue({
    name: 'ollama',
    ping: () => Promise.resolve(online),
    execute: async function* (_step: unknown, context: { taskDescription: string }) {
      asked.push(context.taskDescription)
      yield { type: 'token', content: typeof answer === 'string' ? answer : answer(), role: 'assistant', timestamp: 0 }
    }
  } as unknown as ReturnType<typeof providerRegistry.get>)
})
afterEach(() => {
  globalDb.close()
  openProjectDb(dir).close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

const open = (runId = 'r', model: string | null = 'ollama/m'): ReturnType<typeof openExercise> => openExercise(globalDb, project, runId, model)

describe('the change of a run', () => {
  const diff = (): Promise<string> => runDiff(openProjectDb(dir), dir, 'r')
  const isTheChange = (text: string): void => {
    expect(text).toContain('-// nothing yet\n+module.exports = (a, b) => a + b')
    expect(text).not.toContain('pnpm-lock')
    expect(text).not.toContain('later')
  }

  it('is what its branch adds, without later work or generated files', async () => {
    writeFileSync(join(dir, 'later.js'), 'later\n')
    git('add', '.')
    git('commit', '-qm', 'later')
    isTheChange(await diff())
  })

  it.each([['--no-ff'], ['--ff-only']])('is the same after the project has it (%s)', async (how) => {
    git('merge', '-q', '--no-edit', how, 'shopfloor/run-1')
    writeFileSync(join(dir, 'later.js'), 'later\n')
    git('add', '.')
    git('commit', '-qm', 'later')
    isTheChange(await diff())
  })
})

describe('an exercise', () => {
  it('is about what the run changed, and is written once', async () => {
    const [first, second] = await Promise.all([open(), open()])
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain('+module.exports = (a, b) => a + b')
    expect(first).toEqual(second)
    expect(first).toMatchObject({ runId: 'r', projectId: 'p', title: 'Add two numbers', hasCheck: true, completed: false })
    expect(await open()).toEqual(first)
    expect(listExercises(globalDb)).toEqual([first])
  }, 20_000)

  it('is done once the code passes its check', async () => {
    const { id } = await open()
    expect(await submitExercise(globalDb, id, 'module.exports = () => 4')).toMatchObject({
      passed: false, output: expect.stringMatching(/^1 and 2 should give 3\s*$/)
    })
    // A mistake in the code comes with its place
    expect((await submitExercise(globalDb, id, 'module.exports = () => nope')).output).toMatch(/nope is not defined[^]*exercise\.cjs:1/)
    expect(getTotalXp(globalDb)).toBe(0)
    expect((await submitExercise(globalDb, id, ANSWER.solution)).passed).toBe(true)
    await submitExercise(globalDb, id, ANSWER.solution)
    expect(getTotalXp(globalDb)).toBe(100)
    expect((await open()).completed).toBe(true)
  }, 20_000)

  it.each([
    ['refuses the solution', "throw new Error('no')"],
    ['accepts the starting code', '1 + 1']
  ])('has no check when the one the model wrote %s', async (_what, check) => {
    answer = `Here you go:\n\`\`\`json\n${JSON.stringify({ ...ANSWER, check })}\n\`\`\``
    const exercise = await open()
    expect(exercise.hasCheck).toBe(false)
    expect((await submitExercise(globalDb, exercise.id, 'anything')).passed).toBe(true)
  }, 20_000)

  it('says what is wrong, and can be tried again', async () => {
    await expect(open('none')).rejects.toThrow('no saved work')
    await expect(open('r', null)).rejects.toThrow('No pipeline in this project has a model')
    answer = 'I cannot do that'
    await expect(open()).rejects.toThrow('did not answer with an exercise')
    answer = '{"title": "Half"}'
    await expect(open()).rejects.toThrow('half an exercise')
    online = false
    await expect(open()).rejects.toThrow('ollama/m is not available')
    online = true
    expect(listExercises(globalDb)).toEqual([])
    answer = JSON.stringify({ ...ANSWER, check: null })
    expect(await open()).toMatchObject({ title: 'Add two numbers' })
  })
})

import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { parseRunSpace } from '../../../shared/run-space'
import { compareSnapshot, deleteSnapshot, listSnapshots, restoreSnapshot, saveSnapshot } from '../snapshots'

let dir: string
let project: string
const place = (over = {}): Parameters<typeof saveSnapshot>[0] => ({ cwd: project, limits: { ...parseRunSpace(undefined), ...over } })
const at = (...path: string[]): string => join(project, ...path)
const write = (path: string, text: string): void => {
  mkdirSync(join(at(path), '..'), { recursive: true })
  writeFileSync(at(path), text)
}
/** Every file and link in the project with what it holds, except what a command can't change. */
const contents = (): Record<string, string> =>
  Object.fromEntries(
    readdirSync(project, { recursive: true, withFileTypes: true })
      .map((e) => [join(e.parentPath, e.name).slice(project.length + 1).replaceAll('\\', '/'), e] as const)
      .filter(([path]) => !/^(\.git|\.shopfloor)(\/|$)/.test(path))
      .map(([path, e]) => [path, e.isSymbolicLink() ? `-> ${readlinkSync(at(path))}` : e.isDirectory() ? 'folder' : readFileSync(at(path), 'utf8')])
  )

beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'snapshot-test-')))
  project = join(dir, 'app')
  mkdirSync(at('.git'), { recursive: true })
  write('.gitignore', 'node_modules')
  write('src/a.txt', 'one')
  write('node_modules/pkg/index.js', 'pkg')
  write('shopfloor.yaml', 'version: 1')
  mkdirSync(at('empty'))
  symlinkSync(at('src'), at('link'), 'junction')
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

it('goes back to a snapshot and removes every change since', async () => {
  chmodSync(at('src/a.txt'), 0o755)
  const before = contents()
  await saveSnapshot(place(), 'clean')

  write('src/a.txt', 'two')
  // As long as before, and with its old time set back
  utimesSync(at('src/a.txt'), 1, 1)
  chmodSync(at('src/a.txt'), 0o644)
  write('node_modules/pkg/index.js', 'evil')
  write('node_modules/evil/deep/x.js', 'x')
  rmSync(at('empty'), { recursive: true })
  rmSync(at('.gitignore'))
  rmSync(at('link'), { recursive: true })
  symlinkSync(dir, at('link'), 'junction')

  const changes = await compareSnapshot(place(), 'clean')
  expect(changes.deleted).toEqual([at('node_modules/evil')])
  expect(changes.restored).toEqual(['.gitignore', 'empty', 'link', 'node_modules/pkg/index.js', 'src/a.txt'].map((p) => at(p)))
  expect(readFileSync(at('src/a.txt'), 'utf8')).toBe('two')

  expect(await restoreSnapshot(place(), 'clean')).toEqual(changes)
  expect(contents()).toEqual(before)
  if (process.platform !== 'win32') expect(statSync(at('src/a.txt')).mode & 0o777).toBe(0o755)
  expect(await compareSnapshot(place(), 'clean')).toEqual({ deleted: [], restored: [] })
})

it('does not write through a link that was put in the place of a folder', async () => {
  await saveSnapshot(place(), 'clean')
  mkdirSync(join(dir, 'outside'))
  writeFileSync(join(dir, 'outside/a.txt'), 'mine')
  rmSync(at('src'), { recursive: true })
  symlinkSync(join(dir, 'outside'), at('src'), 'junction')
  await restoreSnapshot(place(), 'clean')
  expect(readFileSync(join(dir, 'outside/a.txt'), 'utf8')).toBe('mine')
  expect(readFileSync(at('src/a.txt'), 'utf8')).toBe('one')
})

it('leaves other names of the same file alone', async () => {
  linkSync(at('node_modules/pkg/index.js'), join(dir, 'store.js'))
  await saveSnapshot(place(), 'clean')
  write('node_modules/pkg/index.js', 'changed')
  await restoreSnapshot(place(), 'clean')
  expect(readFileSync(at('node_modules/pkg/index.js'), 'utf8')).toBe('pkg')
  expect(readFileSync(join(dir, 'store.js'), 'utf8')).toBe('changed')
})

it('leaves alone what a command can’t change: the history, the pipeline file and Shopfloor’s own files', async () => {
  await saveSnapshot(place(), 'clean')
  write('shopfloor.yaml', 'version: 1 # by the person')
  write('.git/refs/heads/new', 'abc')
  await restoreSnapshot(place(), 'clean')
  expect(readFileSync(at('shopfloor.yaml'), 'utf8')).toContain('by the person')
  expect(existsSync(at('.git/refs/heads/new'))).toBe(true)
})

it('lists and deletes snapshots, each with a name of its own', async () => {
  await saveSnapshot(place(), 'a')
  write('src/b.txt', 'only in b')
  await saveSnapshot(place(), 'b')
  expect((await listSnapshots(project)).map(({ name, files, folder }) => [name, files, folder])).toEqual([['b', 4, project], ['a', 3, project]])
  await expect(saveSnapshot(place(), 'a')).rejects.toThrow('There is a snapshot named "a" already.')

  await deleteSnapshot(project, 'a')
  rmSync(at('src'), { recursive: true })
  await restoreSnapshot(place(), 'b')
  expect(readFileSync(at('src/b.txt'), 'utf8')).toBe('only in b')
  await expect(restoreSnapshot(place(), 'a')).rejects.toThrow('There is no snapshot named "a".')
  await deleteSnapshot(project, 'b')
  expect(readdirSync(at('.shopfloor/snapshots/objects'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile())).toEqual([])
})

it('keeps each run’s copy apart from the project', async () => {
  await saveSnapshot(place(), 'clean')
  const outer = project
  project = at('.shopfloor/worktrees/run-1')
  write('src/a.txt', 'in the copy')
  await saveSnapshot(place(), 'clean')
  write('src/a.txt', 'changed')
  await restoreSnapshot(place(), 'clean')
  expect(contents()).toMatchObject({ 'src/a.txt': 'in the copy' })
  expect(readFileSync(join(outer, 'src/a.txt'), 'utf8')).toBe('one')
  expect(await listSnapshots(project)).toHaveLength(1)
  rmSync(project, { recursive: true })
  project = outer
  await saveSnapshot(place(), 'after')
  expect(readdirSync(at('.shopfloor/snapshots')).filter((name) => name.endsWith('.json'))).toHaveLength(2)
})

it('deletes the oldest when they take too much together, and refuses one that is too large', async () => {
  const big = (letter: string): string => letter.repeat(700_000)
  for (const name of ['a', 'b', 'c']) {
    write('big.txt', big(name))
    await saveSnapshot(place({ snapshots_mb: 2 }), name)
  }
  expect((await listSnapshots(project)).map((s) => s.name)).toEqual(['c', 'b'])
  write('bigger.txt', big('d') + big('e'))
  write('big.txt', big('f'))
  await expect(saveSnapshot(place({ snapshots_mb: 1 }), 'd')).rejects.toThrow('This snapshot takes 3 MB, and snapshots_mb in run_space allows 1 MB.')
  expect((await listSnapshots(project)).map((s) => s.name)).toEqual(['c', 'b'])
})

it('goes on when a program that was working on them has stopped', async () => {
  mkdirSync(at('.shopfloor/snapshots'), { recursive: true })
  writeFileSync(at('.shopfloor/snapshots/lock'), '999999999')
  await saveSnapshot(place(), 'clean')
  expect(await listSnapshots(project)).toHaveLength(1)
})

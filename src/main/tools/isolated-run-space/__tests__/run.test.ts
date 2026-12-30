import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { build } from 'esbuild'
import { afterAll, beforeAll, expect, it, describe } from 'vitest'
import type { PortItem } from '../../../../shared/pipeline-types'
import type { ToolResult } from '../../../../shared/tools'
import { killTree, spawnTree } from '../../../process-tree'
import { runToolCommand } from '../../command'

let project: string
beforeAll(() => {
  project = realpathSync.native(mkdtempSync(join(tmpdir(), 'run-tool-test-')))
  // Without the usual hooks folder, as some set up Git
  execFileSync('git', ['init', '-q', '--template=', project])
  writeFileSync(join(project, 'shopfloor.yaml'), 'run_space:\n  minutes: 1\n')
})
afterAll(() => rmSync(project, { recursive: true, force: true }))

type Answer = ToolResult & { items: Array<PortItem & { value: Record<string, unknown> }> }

async function run(...args: string[]): Promise<{ code: number; answer: Answer; live: string; error: string }> {
  let [printed, live, error] = ['', '', '']
  const code = await runToolCommand(['isolated-run-space', 'run', '--json', ...args], {
    env: {},
    cwd: project,
    print: (line) => (printed += line),
    printError: (line) => (error += line),
    write: (text, to) => (live += `${to}:${text}`)
  })
  return { code, answer: (printed === '' ? null : JSON.parse(printed)) as Answer, live, error }
}

describe.runIf(process.platform !== 'win32')('the Isolated run space', () => {
  // In here, so that it finds the packages it needs
  const cli = join(process.cwd(), 'node_modules/.cache/run-test/cli.mjs')
  beforeAll(() => build({ entryPoints: ['src/main/cli.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: cli, logLevel: 'error' }))

  it('passes when the command ends as expected and tried nothing else', async () => {
    const input = join(project, 'in.json')
    writeFileSync(input, JSON.stringify([{ type: 'text', value: 'hello' }]))
    const { code, answer, live } = await run('--command=cat; exit 3', '--exit-code=3', `--input=${input}`)
    expect(code).toBe(0)
    expect(answer).toMatchObject({ passed: true, summary: 'Ended with code 3. It tried nothing outside its limits' })
    expect(live).toBe('stderr:hello')
  })

  it('fails on a blocked attempt, and passes the record on as a log and as evidence', async () => {
    const forbidden = join(homedir(), '.shopfloor-run-test')
    writeFileSync(forbidden, 'secret')
    try {
      let { code, answer } = await run(`--command=cat ${forbidden}; curl -s http://example.com; true`)
      expect(code).toBe(1)
      // macOS can lose the lines of a program (ADR-022), but not every time
      for (let left = 4; process.platform === 'darwin' && left > 0 && !answer.summary.endsWith('2'); left--) ({ code, answer } = await run(`--command=cat ${forbidden}; curl -s http://example.com; true`))
      expect(code).toBe(1)
      expect(answer.summary).toBe('Ended with code 0. Attempts blocked: 2')
      const [log, evidence] = answer.items
      expect(log).toMatchObject({
        type: 'log',
        value: { lines: [{ text: `Blocked ${forbidden}: Tried to read it, by cat`, source: 'cat' }, { text: expect.stringContaining('example.com:80'), source: process.platform === 'linux' ? 'curl' : 'unknown program' }] }
      })
      const file = evidence.value['file'] as { path: string; in: string; sha256: string }
      expect(file.in).toBe('data')
      const saved = readFileSync(join(project, '.shopfloor/files', file.path))
      expect(createHash('sha256').update(saved).digest('hex')).toBe(file.sha256)
      expect(JSON.parse(String(saved))).toMatchObject({ limits: { minutes: 1 }, blocked: [{ target: forbidden }, { target: 'example.com:80' }] })

      // No later command can change it, not even with the whole project to write in
      await run(`--command=echo x > .shopfloor/files/${file.path}; rm -rf .shopfloor/files; mv .shopfloor gone`)
      expect(readFileSync(join(project, '.shopfloor/files', file.path))).toEqual(saved)
    } finally {
      rmSync(forbidden)
    }
  })

  it('undoes the changes of a command that fails, and keeps those of one that passes', async () => {
    writeFileSync(join(project, 'kept.txt'), 'before')
    const failed = await run('--reset', '--command=echo bad > kept.txt; echo x > new.txt; exit 1')
    expect(failed.answer.summary).toBe('Ended with code 1. It tried nothing outside its limits. All its changes to files are undone.')
    expect(readFileSync(join(project, 'kept.txt'), 'utf8')).toBe('before')
    expect(existsSync(join(project, 'new.txt'))).toBe(false)
    expect((await run('--reset', '--command=echo good > kept.txt')).code).toBe(0)
    expect(readFileSync(join(project, 'kept.txt'), 'utf8')).toBe('good\n')
  })

  it('ends when it is asked to, and first undoes the changes', async () => {
    writeFileSync(join(project, 'kept.txt'), 'before')
    const child = spawnTree(process.execPath, [cli, 'tool', 'isolated-run-space', 'run', '--reset', '--command=echo x > kept.txt; echo began; sleep 60'], { cwd: project })
    let error = ''
    child.stderr?.on('data', (text) => (error += String(text)))
    await new Promise<void>((resolve, reject) => {
      child.stdout?.on('data', (text) => String(text).includes('began') && resolve())
      child.once('exit', (code) => reject(new Error(`It ended with ${code} before it was asked to. ${error}`)))
    })
    const asked = Date.now()
    child.kill('SIGTERM')
    child.once('exit', () => process.stderr.write(`STOPPED after ${Date.now() - asked} ms ${error.replaceAll('\n', ' | ')}\n`))
    expect(await new Promise((resolve) => child.once('exit', resolve))).toBe(2)
    expect(readFileSync(join(project, 'kept.txt'), 'utf8')).toBe('before')
  }, 80_000)

  it('stops everything it started when Shopfloor’s command is stopped', async () => {
    const mark = `32${process.pid}`
    const child = spawnTree(process.execPath, [cli, 'tool', 'isolated-run-space', 'run', `--command=sleep ${mark}`], { cwd: project })
    let error = ''
    child.stderr?.on('data', (text) => (error += String(text)))
    const running = (): string => execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' })
    await expect.poll(() => error + running().includes(`\nsleep ${mark}`), { timeout: 10_000 }).toBe('true')
    killTree(child)
    await expect.poll(running, { timeout: 5000 }).not.toContain(`\nsleep ${mark}`)
  }, 20_000)
})

it('saves, lists, restores and deletes snapshots', async () => {
  const snapshots = async (action: string, ...args: string[]): Promise<{ code: number; printed: string }> => {
    let printed = ''
    const add = (line: string): void => void (printed += `${line}\n`)
    const code = await runToolCommand(['isolated-run-space', action, ...args], { env: {}, cwd: project, print: add, printError: add })
    return { code, printed }
  }
  writeFileSync(join(project, 'state.txt'), 'first')
  expect((await snapshots('save-snapshot', '--name=First try')).printed).toContain('Saved the snapshot "First try"')
  expect((await snapshots('list-snapshots')).printed).toContain('- First try: ')
  writeFileSync(join(project, 'state.txt'), 'second')
  expect((await snapshots('restore-snapshot', '--name=First try')).printed).toContain('Put back as they were: 1')
  expect(readFileSync(join(project, 'state.txt'), 'utf8')).toBe('first')
  expect((await snapshots('delete-snapshot', '--name=First try')).code).toBe(0)
  expect(await snapshots('restore-snapshot', '--name=First try')).toEqual({ code: 2, printed: 'There is no snapshot named "First try".\n' })
})

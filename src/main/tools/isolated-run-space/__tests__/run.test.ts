import { execFileSync, spawn } from 'child_process'
import { createHash } from 'crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { build } from 'esbuild'
import { afterAll, beforeAll, expect, it, describe } from 'vitest'
import type { PortItem } from '../../../../shared/pipeline-types'
import type { ToolResult } from '../../../../shared/tools'
import { runToolCommand } from '../../command'

let project: string
beforeAll(() => {
  project = realpathSync.native(mkdtempSync(join(tmpdir(), 'run-tool-test-')))
  mkdirSync(join(project, '.git'))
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

describe.runIf(process.platform === 'linux')('the Isolated run space', () => {
  it('passes when the command ends as expected and tried nothing else', async () => {
    const input = join(project, 'in.json')
    writeFileSync(input, JSON.stringify([{ type: 'text', value: 'hello' }]))
    const { code, answer, live } = await run('--command=cat; exit 3', '--exit-code=3', `--input=${input}`)
    expect(code).toBe(0)
    expect(answer).toMatchObject({ passed: true, summary: 'Ended with code 3. It tried nothing outside its limits.' })
    expect(live).toBe('stderr:hello')
  })

  it('fails on a blocked attempt, and passes the record on as a log and as evidence', async () => {
    const forbidden = join(homedir(), '.shopfloor-run-test')
    writeFileSync(forbidden, 'secret')
    try {
      const { code, answer } = await run(`--command=cat ${forbidden}; curl -s http://example.com; true`)
      expect(code).toBe(1)
      expect(answer.summary).toBe('Ended with code 0. Attempts blocked: 2')
      const [log, evidence] = answer.items
      expect(log).toMatchObject({
        type: 'log',
        value: { lines: [{ text: `Blocked ${forbidden}: Tried to read it, by cat`, source: 'cat' }, { text: expect.stringContaining('example.com:80'), source: 'curl' }] }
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

  it('stops everything it started when Shopfloor’s command is stopped', async () => {
    // In here, so that it finds the packages it needs
    const cli = join(process.cwd(), 'node_modules/.cache/run-test/cli.mjs')
    await build({ entryPoints: ['src/main/cli.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: cli, logLevel: 'error' })
    const mark = `32${process.pid}`
    const child = spawn(process.execPath, [cli, 'tool', 'isolated-run-space', 'run', `--command=sleep ${mark}`], { cwd: project })
    const running = (): string => execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' })
    await expect.poll(running, { timeout: 10_000 }).toContain(`\nsleep ${mark}`)
    child.kill('SIGKILL')
    await expect.poll(running, { timeout: 5000 }).not.toContain(`\nsleep ${mark}`)
  }, 20_000)
})

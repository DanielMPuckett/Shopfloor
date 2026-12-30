import { execFileSync, spawnSync } from 'child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { delimiter, join } from 'path'
import { build } from 'esbuild'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { BUILT_TOOLS } from '../../../shared/tools'
import { TOOL_ACTIONS } from '../actions'
import { placeOnPorts, runToolCommand } from '../command'
import { shopfloorCommandFolder, withShopfloorCommand } from '../shopfloor-command'

let dir: string
beforeAll(() => (dir = mkdtempSync(join(tmpdir(), 'shopfloor-tool-test-'))))
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const ready = { title: 'Fix the sensor', description: 'It reads 0', doneWhen: [{ text: 'It reads 21' }] }
let printed: string[]
let errors: string[]
beforeEach(() => {
  printed = []
  errors = []
})

const shopfloor = (args: string[], env: NodeJS.ProcessEnv = {}): Promise<number> =>
  runToolCommand(args, { env, cwd: dir, print: (l) => printed.push(l), printError: (l) => errors.push(l) })

function input(...values: unknown[]): string {
  const file = join(dir, 'in.json')
  writeFileSync(file, JSON.stringify({ in: values.map((value) => ({ type: 'task', value })) }))
  return file
}

const read = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), 'utf8'))
const check = ['work-board-and-backlog', 'check-ready']

describe('the list of tools', () => {
  it('has a function behind every action, and no others', () => {
    const listed = BUILT_TOOLS.flatMap((t) => t.actions.map((a) => `${t.id}/${a.id}`))
    expect(Object.keys(TOOL_ACTIONS).sort()).toEqual(listed.sort())
  })
})

describe('shopfloor tool', () => {
  it('lists the tools and their actions', async () => {
    expect(await shopfloor(['list'])).toBe(0)
    expect(printed.join('\n')).toMatch(/^work-board-and-backlog .*\n {2}check-ready /m)
  })

  it('reads items from the step’s file, and writes items and the result', async () => {
    const code = await shopfloor(check, {
      SHOPFLOOR_INPUT_ITEMS_PATH: input(ready),
      SHOPFLOOR_OUTPUT_ITEMS_PATH: join(dir, 'out.json'),
      SHOPFLOOR_RESULT_PATH: join(dir, 'result.json'),
      SHOPFLOOR_OUTPUT_PORTS: JSON.stringify([{ id: 'text', type: 'text' }, { id: 'done', type: 'task' }])
    })
    expect(code).toBe(0)
    expect(read('out.json')).toEqual({ text: [], done: [{ type: 'task', value: ready }] })
    expect(read('result.json')).toEqual({
      tool: 'work-board-and-backlog',
      action: 'check-ready',
      passed: true,
      summary: 'Ready to start: 1',
      measures: [{ name: 'Fix the sensor', value: 'ready', ok: true }]
    })
  })

  it('uses the run’s own task when none came along', async () => {
    writeFileSync(join(dir, 'task.json'), JSON.stringify({ type: 'task', value: { ...ready, id: 't' } }))
    expect(await shopfloor(check, { SHOPFLOOR_TASK_PATH: join(dir, 'task.json') })).toBe(0)
  })

  it('returns one task when two branches each bring it with their own results', async () => {
    const from = { tool: 'Agent', madeBy: 'you', at: '2026-12-29T20:00:00Z' }
    const withNote = (id: string): unknown => ({ ...ready, id: 't', attachments: [{ id, name: id, item: { type: 'text', value: id }, from }] })
    await shopfloor([...check, '--input', input(withNote('a'), withNote('b')), '--output', join(dir, 'joined.json')])
    const { out } = read('joined.json') as { out: Array<{ value: { attachments: Array<{ id: string }> } }> }
    expect(out.map((item) => item.value.attachments.map((a) => a.id))).toEqual([['a', 'b']])
  })

  it('ends with 1 when the check fails, and still says what it found', async () => {
    const code = await shopfloor([...check, '--output', join(dir, 'failed.json')], { SHOPFLOOR_INPUT_ITEMS_PATH: input(ready, { title: 'Vague' }) })
    expect(code).toBe(1)
    expect(printed).toContain('  ✗ Vague: needs a goal and what must be true for it to be done')
    expect(read('failed.json')).toMatchObject({ out: [{}, {}] })
  })

  it.each([
    [['nope'], /no tool "nope"/],
    [['work-board-and-backlog', 'nope'], /no action "nope". It has: check-ready/],
    [check, /needs a task/],
    [[...check, '--nope'], /--nope/]
  ])('ends with 2 when it can’t be done: %j', async (args, message) => {
    expect(await shopfloor(args)).toBe(2)
    expect(errors.join()).toMatch(message)
  })

  it('refuses items with the wrong format', async () => {
    expect(await shopfloor([...check, '--input', input({ name: 'x' })])).toBe(2)
    expect(errors.join()).toMatch(/"title" is missing/)
  })
})

describe('placeOnPorts', () => {
  const item = { type: 'circuit', value: {} }
  it('says which items no port takes', () => {
    expect(placeOnPorts([item], [{ id: 't', type: 'task', allowsMixedTypes: false }])).toEqual({ ports: { t: [] }, left: [item] })
  })
})

describe('the shopfloor command in a step’s shell', () => {
  it('starts, passes on what it is given and ends with the right code', async () => {
    const odd = join(dir, "it's 100% odd")
    const cli = join(odd, 'cli.js')
    await build({ entryPoints: ['src/main/cli.ts'], bundle: true, platform: 'node', outfile: cli, logLevel: 'error' })
    const folder = shopfloorCommandFolder(process.execPath, cli)
    const env = withShopfloorCommand(process.env)
    const inShell = (command: string): ReturnType<typeof spawnSync> => spawnSync(command, { shell: true, env, encoding: 'utf8' })

    expect(inShell('shopfloor tool list').stdout).toContain('check-ready')
    const file = input({ title: 'Vague' })
    expect(inShell(`shopfloor tool ${check.join(' ')} --input "${file}"`).status).toBe(1)
    expect(inShell(`shopfloor tool ${check.join(' ')}`).status).toBe(2)

    // Systems clean up temporary folders while the app is open
    rmSync(folder, { recursive: true })
    expect(existsSync(shopfloorCommandFolder(process.execPath, cli))).toBe(true)
  }, 30_000)

  it('is found when Windows has both Path and PATH', () => {
    const env = withShopfloorCommand({ Path: 'hidden', PATH: 'used' }, 'win32')
    expect(Object.keys(env)).toEqual(['PATH'])
    expect(env.PATH).toBe(shopfloorCommandFolder() + delimiter + 'used')
  })

  it('never loads Electron', () => {
    expect(execFileSync(process.execPath, [join(dir, "it's 100% odd", 'cli.js'), 'tool', 'list'], { encoding: 'utf8' })).toContain('check-ready')
    expect(readFileSync(join(dir, "it's 100% odd", 'cli.js'), 'utf8')).not.toMatch(/require\("electron"\)/)
  })
})

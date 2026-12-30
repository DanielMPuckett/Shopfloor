import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createServer, type IncomingMessage, type Server } from 'http'
import { createServer as createSocketServer, type AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedTargetsInput } from '../../../shared/authorized-targets'
import { BUILT_TOOLS, type BuiltTool } from '../../../shared/tools'
import { agentTools } from '../../tools/agent-tools'
import { TOOL_ACTIONS, type RunToolAction } from '../../tools/actions'
import { runToolCommand } from '../../tools/command'
import { AuthorizedNetwork, TargetRefused } from '../network'
import { addressProblem, plainHost, plainTarget, rangeProblem } from '../scope'
import { findTargetsFolder, projectTargetsFolder, readState, saveTargets, targetsFolder, type FindAddresses } from '../store'

const home = vi.hoisted(() => ({ dir: '' }))
vi.mock('os', async (original) => {
  const os = await original<typeof import('os')>()
  return { ...os, userInfo: () => ({ ...os.userInfo(), homedir: home.dir }) }
})

let dir: string
let project: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-targets-'))
  home.dir = join(dir, 'home')
})
beforeEach(() => {
  project = mkdtempSync(join(dir, 'project-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const names: Record<string, string[]> = {
  'shop.example.com': ['203.0.113.5'],
  'pay.example.com': ['203.0.113.5'],
  'local.example.com': ['127.0.0.1'],
  'both.example.com': ['203.0.113.77', '127.0.0.1']
}
const find: FindAddresses = async (name) => names[name] ?? []
const input = (over: Partial<AuthorizedTargetsInput> = {}): AuthorizedTargetsInput => ({
  permission: 'Contract 12, signed by Ada',
  from: '2020-01-01',
  to: '2099-12-31',
  targets: ['127.0.0.1'],
  except: [],
  rules: '',
  ...over
})
const save = (over?: Partial<AuthorizedTargetsInput>): ReturnType<typeof saveTargets> => saveTargets(project, input(over), targetsFolder(), find)

describe('names and addresses', () => {
  it.each([
    ['Shop.Example.com.', 'shop.example.com'],
    ['2130706433', '127.0.0.1'],
    ['0x7f.1', '127.0.0.1'],
    ['::FFFF:127.0.0.1', '127.0.0.1'],
    ['[2001:DB8::0:1]', '2001:db8::1'],
    ['bücher.example', 'xn--bcher-kva.example']
  ])('writes %s as %s', (text, plain) => expect(plainHost(text)).toBe(plain))

  it.each(['*.example.com', 'https://example.com', 'example.com:80', 'a b', 'me@example.com', '192.0.2.0/33', 'example.com/24', 'fe80::1%eth0', ''])('does not take "%s" as a target', (text) =>
    expect(plainTarget(text)).toBeNull()
  )
})

describe('what is on the list', () => {
  it('goes by the address, one outside the range included', async () => {
    const list = await save({ targets: ['192.0.2.0/25', '2001:db8::/64'], except: ['192.0.2.9'] })
    expect(addressProblem(list, '192.0.2.127', '192.0.2.127')).toBeNull()
    expect(addressProblem(list, '192.0.2.128', '192.0.2.128')).toBe('192.0.2.128 is not on the list of authorized targets.')
    expect(addressProblem(list, '192.0.2.9', '192.0.2.9')).toBe('192.0.2.9 must be left alone.')
    expect(addressProblem(list, '2001:db8::5', '2001:db8::5')).toBeNull()
    expect(addressProblem(list, '2001:db8:0:1::5', '2001:db8:0:1::5')).not.toBeNull()
    // Another name for an authorized address reaches nothing else
    expect(addressProblem(list, 'other.example', '192.0.2.7')).toBeNull()
  })

  it('keeps a name to the addresses it had, and leaves its excluded neighbours alone', async () => {
    const list = await save({ targets: ['shop.example.com', '203.0.113.0/24'], except: ['pay.example.com'] })
    expect(addressProblem(list, 'shop.example.com', '203.0.113.5')).toBeNull()
    expect(addressProblem(list, 'shop.example.com', '10.0.0.1')).toBe('shop.example.com leads to 10.0.0.1, which is not on the list of authorized targets.')
    expect(addressProblem(list, 'api.pay.example.com', '203.0.113.6')).toBe('api.pay.example.com must be left alone.')
    expect(addressProblem(list, '203.0.113.5', '203.0.113.5')).toContain('also belongs to pay.example.com')
  })

  it('takes a range only when all of it is inside one entry', async () => {
    const list = await save({ targets: ['192.0.2.0/25', '198.51.100.7'] })
    expect(rangeProblem(list, '192.0.2.64/26')).toBeNull()
    expect(rangeProblem(list, '192.0.2.0/24')).not.toBeNull()
    expect(rangeProblem(list, '198.51.100.7/32')).toBeNull()
    expect(rangeProblem(list, '0.0.0.0/0')).not.toBeNull()
    expect(rangeProblem(list, '::/0')).not.toBeNull()
  })
})

describe('saving', () => {
  it('keeps the list outside the project, and finds it from a run’s copy', async () => {
    await save({ targets: ['shop.example.com', ' 127.0.0.1 ', '127.0.0.1', ''], rules: ' Only at night ' })
    expect(readdirSync(project)).toEqual([])
    const { list } = readState(project)
    expect(list).toMatchObject({ targets: [{ target: 'shop.example.com', addresses: ['203.0.113.5'] }, { target: '127.0.0.1' }], rules: 'Only at night' })
    const copy = join(project, '.shopfloor', 'worktrees', 'run-1', 'src')
    mkdirSync(copy, { recursive: true })
    expect(findTargetsFolder(copy)).toBe(projectTargetsFolder(project))
  })

  it.each([
    [{ permission: ' ' }, 'Say who gave permission.'],
    [{ to: '2019-01-01' }, 'The last day is before the first day.'],
    [{ from: '' }, 'Choose the first and the last day.'],
    [{ targets: [''] }, 'Name at least one target.'],
    [{ targets: ['*.example.com'] }, '"*.example.com" is not a name'],
    [{ targets: ['nowhere.example'] }, 'nowhere.example could not be found']
  ])('refuses %j', async (over, problem) => expect(save(over)).rejects.toThrow(problem))

  it('allows nothing when the file is damaged', async () => {
    await save()
    writeFileSync(join(projectTargetsFolder(project), 'list.json'), '{"targets":')
    expect(() => readState(project)).toThrow("can't be read")
  })
})

describe('the network of a tool', () => {
  let server: Server
  let port: number
  let seen: IncomingMessage[]
  let refused: string[]
  let answer: (path: string) => { status: number; location?: string }

  beforeAll(async () => {
    server = createServer((request, response) => {
      seen.push(request)
      const { status, location } = answer(request.url ?? '')
      response.writeHead(status, location != null ? { location } : {}).end('hello')
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    port = (server.address() as AddressInfo).port
  })
  afterAll(() => void server.close())
  beforeEach(() => {
    seen = []
    refused = []
    answer = () => ({ status: 200 })
  })

  const open = async (over?: Partial<AuthorizedTargetsInput>, look: FindAddresses = find, now = new Date()): Promise<AuthorizedNetwork> =>
    new AuthorizedNetwork(await save(over), (target, reason) => refused.push(`${target}: ${reason}`), look, () => now)

  it('reaches a listed name at the address that was checked', async () => {
    const look = vi.fn(find)
    const network = await open({ targets: ['local.example.com'] }, look)
    const response = await network.request(`http://local.example.com:${port}/a?b=1`)
    expect([response.status, response.body.toString()]).toEqual([200, 'hello'])
    expect([seen[0].headers.host, seen[0].url]).toEqual([`local.example.com:${port}`, '/a?b=1'])
    expect(look).toHaveBeenCalledTimes(1)
  })

  it('only uses the allowed addresses of a name', async () => {
    const network = await open()
    expect(await network.check('both.example.com')).toEqual(['127.0.0.1'])
  })

  it('refuses another target before it sends anything', async () => {
    const network = await open({ targets: ['192.0.2.1'] })
    await expect(network.request(`http://127.0.0.1:${port}/`)).rejects.toThrow(TargetRefused)
    await expect(network.connect('127.0.0.1', port)).rejects.toThrow(TargetRefused)
    await expect(network.request(`http://2130706433:${port}/`)).rejects.toThrow(TargetRefused)
    await expect(network.request('file:///etc/hosts')).rejects.toThrow(TargetRefused)
    expect(seen).toEqual([])
    expect(refused).toHaveLength(4)
  })

  it('does not even look up a name to leave alone', async () => {
    const look = vi.fn(find)
    const network = await open({ except: ['pay.example.com'] }, look)
    await expect(network.check('pay.example.com')).rejects.toThrow('must be left alone')
    expect(look).not.toHaveBeenCalled()
  })

  it('refuses a listed name that now leads elsewhere', async () => {
    const network = await open({ targets: ['shop.example.com'] }, async () => ['127.0.0.1'])
    await expect(network.request(`http://shop.example.com:${port}/`)).rejects.toThrow('shop.example.com leads to 127.0.0.1')
    expect(seen).toEqual([])
  })

  it('refuses outside the dates', async () => {
    const range = { from: '2026-03-01', to: '2026-03-02' }
    await expect((await open(range, find, new Date(2026, 1, 28, 23, 59))).check('127.0.0.1')).rejects.toThrow('starts on 2026-03-01')
    await expect((await open(range, find, new Date(2026, 2, 3))).check('127.0.0.1')).rejects.toThrow('ended on 2026-03-02')
    expect(await (await open(range, find, new Date(2026, 2, 2, 23, 59))).check('127.0.0.1')).toEqual(['127.0.0.1'])
  })

  it('follows a redirect inside the list, and refuses one that leads outside', async () => {
    const network = await open()
    answer = (path) => (path === '/start' ? { status: 302, location: '/end' } : { status: 200 })
    expect((await network.request(`http://127.0.0.1:${port}/start`)).url).toBe(`http://127.0.0.1:${port}/end`)
    answer = () => ({ status: 302, location: 'http://shop.example.com/' })
    await expect(network.request(`http://127.0.0.1:${port}/`)).rejects.toThrow('shop.example.com leads to 203.0.113.5')
    expect(refused).toHaveLength(1)
  })

  it('does not take a sign-in along to another site', async () => {
    const network = await open()
    answer = (path) => (path === '/start' ? { status: 307, location: `http://local.example.com:${port}/end` } : { status: 200 })
    await network.request(`http://127.0.0.1:${port}/start`, { method: 'POST', body: 'x', headers: { Authorization: 'secret', 'X-Test': '1' } })
    expect(seen[1].headers).toMatchObject({ 'x-test': '1', host: `local.example.com:${port}` })
    expect([seen[1].headers.authorization, seen[1].method]).toEqual([undefined, 'POST'])
  })

  it('opens a plain connection', async () => {
    const echo = createSocketServer((socket) => socket.end('ready'))
    await new Promise<void>((done) => echo.listen(0, '127.0.0.1', done))
    const socket = await (await open()).connect('127.0.0.1', (echo.address() as AddressInfo).port)
    expect(await new Promise((done) => socket.once('data', (data) => done(data.toString())))).toBe('ready')
    socket.destroy()
    echo.close()
  })
})

describe('a tool that has a target', () => {
  const run = vi.fn<RunToolAction>(async ({ network, options }) => {
    await network?.check(String(options['also'] ?? options['at']))
    return { passed: true, summary: 'Reached' }
  })
  const probe: BuiltTool = {
    id: 'probe',
    name: 'Probe',
    group: 'Test',
    field: 'Test',
    summary: 'Tests a system.',
    accepts: [],
    actions: [
      {
        id: 'scan',
        name: 'Scan',
        summary: 'Scans.',
        target: 'at',
        options: [
          { name: 'at', kind: 'text', summary: 'The target', required: true },
          { name: 'also', kind: 'text', summary: 'Another' }
        ]
      }
    ]
  }
  const tools = BUILT_TOOLS as BuiltTool[]
  const actions = TOOL_ACTIONS as Record<string, RunToolAction>
  beforeAll(() => {
    tools.push(probe)
    actions['probe/scan'] = run
  })
  afterAll(() => {
    tools.pop()
    delete actions['probe/scan']
  })
  beforeEach(() => void run.mockClear())

  let errors: string[]
  const scan = (...args: string[]): Promise<number> => {
    errors = []
    return runToolCommand(['probe', 'scan', ...args], {
      env: { SHOPFLOOR_PIPELINE: 'nightly', SHOPFLOOR_STEP: 'scan', SHOPFLOOR_RUN_ID: 'r1' },
      cwd: project,
      print: () => undefined,
      printError: (line) => errors.push(line)
    })
  }

  it.each(['127.0.0.1', '127.0.0.1:8080', 'http://127.0.0.1:1/a', '127.0.0.1/32'])('runs on %s when that is on the list', async (aim) => {
    await save()
    expect(await scan(`--at=${aim}`, '--also=127.0.0.1')).toBe(0)
  })

  it('does not start one address outside the list, and records that', async () => {
    await save({ targets: ['192.0.2.0/25'] })
    for (const aim of ['192.0.2.128', '192.0.2.0/24', 'http://192.0.2.128/x']) expect(await scan(`--at=${aim}`)).toBe(2)
    expect(run).not.toHaveBeenCalled()
    expect(readState(project).refused).toHaveLength(3)
    expect(readState(project).refused[2]).toMatchObject({
      tool: 'Probe',
      action: 'Scan',
      target: '192.0.2.128',
      reason: '192.0.2.128 is not on the list of authorized targets.',
      pipeline: 'nightly',
      step: 'scan',
      runId: 'r1'
    })
  })

  it('refuses and records what the action tries later on', async () => {
    await save()
    expect(await scan('--at=127.0.0.1', '--also=192.0.2.1')).toBe(2)
    expect(readState(project).refused).toHaveLength(1)
  })

  it('refuses everything without a list, and records it with the project of a run’s copy', async () => {
    const copy = join(project, '.shopfloor', 'worktrees', 'run-1')
    mkdirSync(copy, { recursive: true })
    const outer = project
    project = copy
    expect(await scan('--at=127.0.0.1')).toBe(2)
    expect(errors[0]).toContain('no list of authorized targets')
    expect(readState(outer)).toMatchObject({ list: null, refused: [{ target: '127.0.0.1' }] })
  })

  it('tells an agent what it may work on', async () => {
    const describeIt = (): string | undefined =>
      agentTools(['probe/scan'], { received: [], task: () => null, env: { runId: 'r', pipelineName: 'p', stepName: 's', stepKey: 'k' }, cwd: project, approve: async () => true, onUse: () => undefined, onItems: () => undefined }).get('probe_scan')?.description
    expect(describeIt()).toContain('a person has to name the authorized targets')
    await save({ except: ['127.0.0.2'], rules: 'Only at night.' })
    expect(describeIt()).toContain('from 2020-01-01 to 2099-12-31: 127.0.0.1. Leave alone: 127.0.0.2. Rules: Only at night.')
  })
})

describe('every built tool', () => {
  it('names its target with a required text option', () => {
    for (const action of BUILT_TOOLS.flatMap((tool) => tool.actions).filter((a) => a.target != null)) {
      expect(action.options?.find((o) => o.name === action.target)).toMatchObject({ kind: 'text', required: true })
    }
  })

  it('reaches other systems only through the authorized network', () => {
    // The folders under src/main/tools hold the actions. A tool that isn't for security and needs the network is named here.
    const allowed: string[] = []
    const root = join(__dirname, '../../tools')
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /[\\/]/.test(f) && f.endsWith('.ts') && !f.includes('__tests__'))
    expect(files.length).toBeGreaterThan(0)
    const direct = files.filter((f) => /from '(node:)?(net|http|https|http2|tls|dgram|dns|dns\/promises|undici|electron)'|\bfetch\(|\bWebSocket\(/.test(readFileSync(join(root, f), 'utf8')))
    expect(direct).toEqual(allowed)
  })
})

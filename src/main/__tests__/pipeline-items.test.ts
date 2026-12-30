import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { Edge, GraphNode, Pipeline, Port, PortItem, Rule, ShopfloorConfig } from '../../shared/pipeline-types'
import type { InvokeModelStep, RunContext } from '../../shared/provider-types'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { getDatabase } from '../db/database'
import { getWaveSteps } from '../game/wave-service'
import { executePipeline, requestManualTakeover, resolveGate, type PipelineContext } from '../pipeline/runner'
import type { TaskAttachment } from '../../shared/item-types'
import { SAMPLE_CIRCUIT, sampleFiles } from '../../shared/sample-project'
import { findToolAction } from '../../shared/tools'
import { buildCommand } from '../testing/build-command'
import { taskAsItem } from '../tasks/task-items'
import { listTasks } from '../tasks/task-status'
import { describeInputs, parseReturnedItems, type StepInputs } from '../pipeline/step-items'

// ---------------------------------------------------------------------------
// Items really passing between steps (ADR-015). Commands are real `node`
// processes reading and writing the real item files; only the model provider,
// the git worktree and the branch output are stand-ins.
// ---------------------------------------------------------------------------

let dir: string
const { agent, program } = vi.hoisted(() => ({ agent: vi.fn(), program: { path: '' } }))
/** For an agent that does more than answer. */
let agentTurn: ((name: string, ctx: RunContext) => Promise<string>) | null = null

// The app's command, which is only built with the app
vi.mock('../tools/shopfloor-command', () => ({
  shopfloorProgram: () => ({ command: process.execPath, args: [program.path], env: {} }),
  withShopfloorCommand: (env: NodeJS.ProcessEnv) => ({ ...env })
}))
beforeAll(async () => {
  program.path = await buildCommand()
})
afterAll(() => rmSync(program.path, { force: true }))

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../worktree/manager', () => ({
  createWorktree: vi.fn(async () => ({
    session: { id: 'ws' },
    path: dir,
    branch: 'b',
    cleanup: async (): Promise<void> => undefined
  }))
}))
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn(() => ({
      name: 'ollama',
      execute: (step: InvokeModelStep, ctx: RunContext) =>
        (async function* () {
          const said = agentTurn != null ? await agentTurn(step.name, ctx) : (agent(step.name, ctx) as string)
          yield { type: 'token' as const, content: said, timestamp: 0 }
        })()
    }))
  }
}))
vi.mock('../output/branch-output', () => ({
  hasChanges: vi.fn(async () => true),
  saveUnfinishedWork: vi.fn(async () => false),
  writeBranchOutput: vi.fn(async () => ({ mode: 'local', branchName: 'b', branchUrl: null, prUrl: null }))
}))

type Ports = Record<string, PortItem[]>

const port = (id: string, type = 'any', minItems = 0): Port => ({
  id,
  type,
  minItems,
  maxItems: null,
  allowsMixedTypes: false
})
const text = (value: string): PortItem => ({ type: 'text', value })

/**
 * A custom step. `body` is JavaScript with `input` (the items received) and
 * `give(ports)` (returns items); every step also logs what it received.
 */
function script(id: string, body: string, extra: Partial<GraphNode> = {}): GraphNode {
  const file = join(dir, `${id}.cjs`)
  writeFileSync(
    file,
    `const fs = require('fs')
const input = JSON.parse(fs.readFileSync(process.env.SHOPFLOOR_INPUT_ITEMS_PATH, 'utf8'))
const give = (ports) => fs.writeFileSync(process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH, JSON.stringify(ports))
fs.appendFileSync(${JSON.stringify(join(dir, `${id}.log`))}, JSON.stringify(input) + '\\n')
${body}`
  )
  return node(id, { type: 'custom', name: id, exec: `node "${file}"` }, extra)
}

function node(id: string, step: GraphNode['step'], extra: Partial<GraphNode> = {}): GraphNode {
  return { id, name: id, step, inputPorts: [port('in')], outputPorts: [port('out')], rules: [], ...extra }
}

/** What a script received, one entry for each time it ran. Leaves out the run's own task, which every first step gets. */
function received(id: string): Ports[] {
  return receivedAll(id).map((ports) =>
    Object.fromEntries(
      Object.entries(ports).flatMap(([name, items]) => {
        const others = items.filter((item) => (item.value as { id?: string } | null)?.id == null)
        return others.length > 0 || items.length === 0 ? [[name, others]] : []
      })
    )
  )
}

function receivedAll(id: string): Ports[] {
  const file = join(dir, `${id}.log`)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Ports)
}

/** `a.out>b.in`, with the text as the edge's id. */
function edge(id: string): Edge {
  const [from, to] = id.split('>').map((end) => end.split('.'))
  return { id, sourceNodeId: from[0], sourcePortId: from[1], targetNodeId: to[0], targetPortId: to[1] }
}

const graph = (nodes: GraphNode[], edges: string[] = [], extra: Partial<Pipeline> = {}): Pipeline => ({
  steps: [],
  nodes,
  edges: edges.map(edge),
  entryPoints: [],
  ...extra
})

const loopRule = (loopBackEdgeId: string): Rule => ({
  id: `loop-${loopBackEdgeId}`,
  kind: 'loop',
  tier: 'overridable',
  governanceScope: 'both',
  condition: { source: 'check' },
  loopBackEdgeId,
  maxIterations: 3
})

let db: Database.Database
let runId: string
const send = vi.fn()

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-pipeline-items-'))
  db = getDatabase(':memory:')
  runId = crypto.randomUUID()
  db.prepare("INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'p', ?, 0, 0)").run(dir)
  db.prepare(
    "INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES ('t', 'p', 't', '', 'pending', 0, 0)"
  ).run()
  db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, 't', 'pending')").run(runId)
  send.mockReset()
  agent.mockReset().mockReturnValue('reply')
  agentTurn = null
})

afterEach(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

async function run(
  pipelines: Pipeline | ShopfloorConfig['pipelines'],
  extra: Partial<PipelineContext> = {}
): Promise<{ status: string; error: string | null }> {
  await executePipeline({
    db,
    globalDb: db,
    win: { webContents: { send } } as never,
    projectId: 'p',
    projectPath: dir,
    taskId: 't',
    runId,
    config: {
      version: 1,
      project: { name: 'p', max_worktrees: 1, output: { mode: 'local' } },
      pipelines: 'default' in pipelines ? pipelines : { default: pipelines },
      environment: { ports: [] },
      improvement_loop: { dimensions: [], triggers: { manual: true } }
    },
    pipelineName: 'default',
    // Skips grading, code analysis and other work after a run.
    isEvaluation: true,
    ...extra
  })
  return db.prepare('SELECT status, error FROM runs WHERE id = ?').get(runId) as { status: string; error: string | null }
}

const ok = { status: 'success', error: null }

describe('items passed along an edge', () => {
  it('reach the next custom step unchanged, each on the port its edge leads to', async () => {
    const circuit = { name: 'Sensor', parts: [{ ref: 'R1', ohms: 4700 }], nets: [], note: 'quotes " and\nnew lines' }
    const draw = script('draw', `give({ circuit: [{ value: ${JSON.stringify(circuit)} }], notes: [{ value: 'n1' }, { value: 'n2' }] })`, {
      outputPorts: [port('circuit', 'circuit'), port('notes', 'text')]
    })
    const check = script('check', '', { inputPorts: [port('c', 'circuit'), port('n', 'text')] })

    expect(await run(graph([draw, check], ['draw.circuit>check.c', 'draw.notes>check.n']))).toEqual(ok)
    expect(received('draw')).toEqual([{}])
    expect(received('check')).toEqual([{ c: [{ type: 'circuit', value: circuit }], n: [text('n1'), text('n2')] }])
  })

  it('can be written as UTF-16, as Windows PowerShell does', async () => {
    const first = script('first', "fs.writeFileSync(process.env.SHOPFLOOR_OUTPUT_ITEMS_PATH, '\\uFEFF{\"out\":[{\"value\":\"é\"}]}', 'utf16le')")
    expect(await run(graph([first, script('last', '')], ['first.out>last.in']))).toEqual(ok)
    expect(received('last')).toEqual([{ in: [{ type: 'any', value: 'é' }] }])
  })

  it('are what a command printed when it returns nothing itself, in a plain list of steps too', async () => {
    const first = script('first', "console.log('hello'); console.log('there')")
    const last = script('last', '')
    expect(await run({ steps: [first.step, last.step] })).toEqual(ok)
    expect(received('last')).toEqual([{ in: [text('hello\nthere')] }])
  })

  it('reach an agent in its prompt, and its reply goes on to the next step', async () => {
    const first = script('first', "give({ out: [{ type: 'finding', value: { title: 'Loose wire', severity: 'high' } }] })")
    const review = node('review', { type: 'invoke-model', name: 'review', model: 'ollama/x' })
    const last = script('last', '')

    expect(await run(graph([first, review, last], ['first.out>review.in', 'review.out>last.in']))).toEqual(ok)
    const [, ctx] = agent.mock.calls[0] as [string, RunContext]
    expect(ctx.inputText).toContain('<item port="in" type="finding">')
    expect(ctx.inputText).toContain('"severity": "high"')
    expect(received('last')).toEqual([{ in: [text('reply')] }])
  })

  it('from parallel branches all arrive at the step that joins them, in edge order', async () => {
    const nodes = [
      script('start', "give({ out: [{ value: 's' }] })"),
      script('b', "give({ out: [{ type: 'text', value: 'b' }] })"),
      script('c', "give({ out: [{ type: 'text', value: 'c' }] })"),
      script('join', '', { inputPorts: [port('in', 'any', 2)] })
    ]
    // b runs before c, but c's edge into the join comes first.
    const edges = ['start.out>b.in', 'start.out>c.in', 'c.out>join.in', 'b.out>join.in']
    expect(await run(graph(nodes, edges))).toEqual(ok)
    expect(received('join')).toEqual([{ in: [text('c'), text('b')] }])
  })

  it('pass through a human gate', async () => {
    const nodes = [
      script('first', "give({ out: [{ type: 'pr', value: 7 }] })"),
      node('gate', { type: 'human-gate', name: 'gate' }),
      script('last', '')
    ]
    const done = run(graph(nodes, ['first.out>gate.in', 'gate.out>last.in']))
    await vi.waitFor(() => expect(send.mock.calls.some(([ch]) => ch === IPC_CHANNELS.RUN_GATE_PENDING)).toBe(true), 5000)
    resolveGate(runId, 'gate', 'approve')
    expect(await done).toEqual(ok)
    expect(received('last')).toEqual([{ in: [{ type: 'pr', value: 7 }] }])
  })

  it('do not start a step that needs one when the list is empty', async () => {
    const nodes = [script('first', 'give({ out: [] })'), script('needs', '', { inputPorts: [port('in', 'any', 1)] })]
    expect(await run(graph(nodes, ['first.out>needs.in']))).toEqual(ok)
    expect(received('needs')).toEqual([])
  })

  it('fail the step when they do not fit its ports', async () => {
    const result = await run(graph([script('first', "give({ nope: [{ value: 1 }] })")]))
    expect(result.status).toBe('failed')
    expect(result.error).toContain('no output port "nope". Its output ports: out')
  })
})

describe('the run’s own task', () => {
  const own = { type: 'task', value: { id: 't', title: 't' } }
  const from = { tool: 'Schematic editor', madeBy: 'you', at: '2026-12-29T20:00:00Z' }
  const attached = (id: string, value = 'x'): TaskAttachment => ({ id, name: id, item: { type: 'text', value }, from })
  const withItems = (...attachments: TaskAttachment[]): PortItem => ({ type: 'task', value: { id: 't', title: 't', attachments } })

  it('goes to the first steps, on a port that takes it, and not to later ones', async () => {
    const nodes = [
      script('any', 'give({ out: [] })'),
      script('own', 'give({ out: [] })', { inputPorts: [port('text', 'text'), port('task', 'task')] }),
      script('neither', 'give({ out: [] })', { inputPorts: [port('text', 'text')] }),
      script('later', '')
    ]
    expect(await run(graph(nodes, ['any.out>later.in']))).toEqual(ok)
    expect(receivedAll('any')).toEqual([{ in: [own] }])
    expect(receivedAll('own')).toEqual([{ task: [own] }])
    expect(receivedAll('neither')).toEqual([{}])
    expect(receivedAll('later')).toEqual([{ in: [] }])
  })

  it('keeps what steps attach to it, and brings it to the next run', async () => {
    const give = (...a: TaskAttachment[]): string => `give({ out: [${JSON.stringify(withItems(...a))}] })`
    const nodes = [script('a', give(attached('one'), attached('two'))), script('b', give(attached('two', 'better')))]
    expect(await run(graph(nodes, ['a.out>b.in']))).toEqual(ok)
    // A step that leaves something out doesn't remove it
    expect(taskAsItem(db, 't')).toEqual(withItems(attached('one'), attached('two', 'better')))
    expect(listTasks(db, 'p')[0].items).toEqual([
      { id: 'one', name: 'one', type: 'text', from },
      { id: 'two', name: 'two', type: 'text', from }
    ])
    await run(graph([script('next', '')]))
    expect(receivedAll('next')).toEqual([{ in: [withItems(attached('one'), attached('two', 'better'))] }])
  })

  it('keeps what a failed check attached', async () => {
    await run(graph([script('a', `give({ out: [${JSON.stringify(withItems(attached('why')))}] }); process.exitCode = 1`, { rules: [loopRule('none')] })]))
    expect(listTasks(db, 'p')[0].items).toHaveLength(1)
  })

  it('is not told twice to an agent, unless something is attached', () => {
    const inputs = (...items: PortItem[]): StepInputs => ({ ports: { in: items }, items, feedback: [], received: true })
    expect(describeInputs(inputs(own), 't').text).toBe('')
    expect(describeInputs(inputs(own), 'other').text).toContain('"title": "t"')
    const { text: shown } = describeInputs(inputs(withItems(attached('one', 'alone'), attached('two', 'only here')), text('alone')), 't')
    expect(shown.match(/alone/g)).toHaveLength(1)
    expect(shown).toContain('only here')
  })
})

describe('a step that can only return text', () => {
  it('fails when its ports hold something else', async () => {
    const say = script('say', "console.log('hi')", { outputPorts: [port('out', 'circuit')] })
    expect(await run(graph([say]))).toEqual({ status: 'failed', error: 'Step "say" should return circuit items, but it only returned text.' })
  })

  it('still says what went wrong to the step that handles it', async () => {
    const risky = script('risky', "console.error('no power'); process.exitCode = 1", {
      outputPorts: [port('out', 'circuit')],
      rules: [{ id: 'f', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'risky.out>fix.in' }]
    })
    expect(await run(graph([risky, script('fix', '')], ['risky.out>fix.in']))).toEqual(ok)
    expect(received('fix')[0]['in'][0]).toMatchObject({ type: 'text', value: expect.stringContaining('no power') as string })
  })
})

describe('an agent whose ports hold other types', () => {
  const agentWith = (outputPorts: Port[], step: Partial<InvokeModelStep> = {}): GraphNode =>
    node('look', { type: 'invoke-model', name: 'look', model: 'claude-x', ...step }, { outputPorts })
  const last = (): GraphNode => script('last', '', { inputPorts: [port('t'), port('f')] })
  const both = [port('text', 'text'), port('found', 'finding')]
  const edges = ['look.text>last.t', 'look.found>last.f']
  const finding = { title: 'Open door', severity: 'high' }
  const block = (value: unknown): string => `Done.\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``
  /** Does what an agent with file tools does. */
  const writes = (value: unknown) => (_name: string, ctx: RunContext): string => {
    const file = /\.shopfloor-step-outputs\/items-\w+\.json/.exec(ctx.inputText ?? '')
    writeFileSync(join(dir, file?.[0] ?? 'none'), typeof value === 'string' ? value : JSON.stringify(value))
    return 'Looked around.'
  }

  it('is told the format, and returns the items it writes besides its reply', async () => {
    agent.mockImplementation(writes({ finding: [finding, { ...finding, title: 'Open window' }] }))
    expect(await run(graph([agentWith(both), last()], edges))).toEqual(ok)
    expect(received('last')).toEqual([
      { t: [text('Looked around.')], f: [{ type: 'finding', value: finding }, { type: 'finding', value: { ...finding, title: 'Open window' } }] }
    ])
    const asked = (agent.mock.calls[0][1] as RunContext).inputText
    expect(asked).toContain('Format of a finding item')
    expect(asked).toContain('"critical"')
    expect(listTasks(db, 'p')[0].items).toMatchObject([
      { name: 'Open door', type: 'finding', from: { tool: 'Agent "look"', step: 'look' } },
      { name: 'Open window' }
    ])
    // Not part of the work
    expect(readdirSync(join(dir, '.shopfloor-step-outputs'))).toEqual([])
  })

  it('in Ollama is held to the format after its work', async () => {
    agent.mockReturnValue(block({ finding: [finding] }))
    expect(await run(graph([agentWith([port('found', 'finding')], { model: 'ollama/x' }), last()], ['look.found>last.f']))).toEqual(ok)
    const { inputText, endWith } = agent.mock.calls[0][1] as RunContext
    expect(inputText).not.toContain('JSON Schema')
    expect(endWith?.question).toContain('finding')
    const { finding: list } = endWith?.schema['properties'] as Record<string, { type: string; items: { required: string[]; properties: Record<string, unknown> } }>
    expect(list).toMatchObject({ type: 'array', items: { required: ['title', 'severity'], properties: { title: { type: 'string' }, severity: { enum: ['info', 'low', 'medium', 'high', 'critical'] } } } })
    // Not every program that writes to a format knows these
    expect(JSON.stringify(endWith?.schema)).not.toMatch(/"(pattern|minLength|maximum|minimum|exclusiveMinimum)":/)
  })

  it('can end its reply with the items when it has no file tools', async () => {
    agent.mockReturnValue(block({ finding: [finding] }))
    expect(await run(graph([agentWith([port('found', 'finding')]), last()], ['look.found>last.f']))).toEqual(ok)
    expect(received('last')[0]['f']).toEqual([{ type: 'finding', value: finding }])
  })

  it('may have nothing to report', async () => {
    agent.mockReturnValue(block({ finding: [] }))
    expect(await run(graph([agentWith(both), last()], edges))).toEqual(ok)
    expect(received('last')[0]['f']).toEqual([])
  })

  it('is asked to correct a wrong item, with what was wrong and what it said', async () => {
    agent.mockReturnValueOnce(block({ finding: [{ ...finding, severity: 'awful' }] })).mockReturnValueOnce(block({ finding: [finding] }))
    expect(await run(graph([agentWith(both), last()], edges))).toEqual(ok)
    expect(agent).toHaveBeenCalledTimes(2)
    const again = (agent.mock.calls[1][1] as RunContext).inputText
    expect(again).toContain('finding, number 1:')
    expect(again).toContain('severity')
    expect(again).toContain('awful')
    expect(received('last')[0]['f']).toEqual([{ type: 'finding', value: finding }])
  })

  it('fails the step after two corrections', async () => {
    const { status, error } = await run(graph([agentWith(both), last()], edges))
    expect(status).toBe('failed')
    expect(error).toContain('"look" did not return items Shopfloor can use, also after 2 corrections.')
    expect(agent).toHaveBeenCalledTimes(3)
    expect(received('last')).toEqual([])
  })

  it('returns files it made, with their real size and fingerprint', async () => {
    writeFileSync(join(dir, 'a.pcap'), 'abc')
    agent.mockImplementation(writes({ capture: [{ name: 'a', kind: 'network', file: { path: 'a.pcap', bytes: 9 } }] }))
    expect(await run(graph([agentWith([port('found', 'capture')]), last()], ['look.found>last.f']))).toEqual(ok)
    expect(received('last')[0]['f'][0].value).toEqual({
      name: 'a',
      kind: 'network',
      file: { path: 'a.pcap', bytes: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }
    })
  })

  it.each([
    ['is not there', { path: 'gone.pcap' }, 'the file "gone.pcap" does not exist.'],
    ['is outside the project', { path: '../a.pcap' }, 'inside the project'],
    ['is in Shopfloor’s own folder', { path: 'a.pcap', in: 'data' }, 'can only return files from the project folder']
  ])('can not return a file that %s', async (_case, file, problem) => {
    agent.mockImplementation(writes({ capture: [{ name: 'a', kind: 'network', file }] }))
    expect((await run(graph([agentWith([port('found', 'capture')])]))).error).toContain(problem)
  })

  it.each([
    ['broken JSON', '{', 'not valid JSON'],
    ['a list', [], 'must be an object'],
    ['a type nobody asked for', { finding: [], circuit: [] }, '"circuit" is not one of the types'],
    ['no list for its type', {}, '"finding" must hold a list'],
    ['too many', { finding: [finding, finding] }, 'may return only 1']
  ])('is told about %s', async (_case, value, problem) => {
    agent.mockImplementation(writes(value))
    expect((await run(graph([agentWith([{ ...port('found', 'finding'), maxItems: 1 }])]))).error).toContain(problem)
  })

  it('keeps what every run of a per-item step made', async () => {
    const list = script('list', "give({ out: [1, 2].map((value) => ({ type: 'number', value })) })")
    const each = node('each', { type: 'per-item', name: 'each', subPipelineName: 'sub', waitForAll: true })
    agent.mockImplementation(writes({ finding: [finding] }))
    expect(await run({ default: graph([list, each], ['list.out>each.in']), sub: graph([agentWith(both)]) })).toEqual(ok)
    expect(listTasks(db, 'p')[0].items).toHaveLength(2)
  })
})

describe('an agent that uses Shopfloor’s tools', () => {
  const CHECK = 'work-board-and-backlog/check-ready'
  const NAME = 'work_board_and_backlog_check_ready'
  const worker = (tools?: string[]): GraphNode => node('work', { type: 'invoke-model', name: 'work', model: 'ollama/x', ...(tools != null ? { tools } : {}) })
  const lastTry = (): ReturnType<typeof getWaveSteps>[number] | undefined => getWaveSteps(db, runId).find((s) => s.stepName === 'work')
  /** Lets the agent call its tools, one after the other. */
  const calls = (...args: Array<Record<string, unknown>>): string[] => {
    const answers: string[] = []
    agentTurn = async (_name, ctx) => {
      for (const arg of args) answers.push((await ctx.mcpTools?.get(NAME)?.call(arg))?.content ?? 'no such tool')
      return 'Done.'
    }
    return answers
  }
  const ready = { type: 'task', value: { title: 'New', description: 'Do it', doneWhen: [{ text: 'It works' }] } }

  it('is given only the actions its step names', async () => {
    const seen: string[][] = []
    agentTurn = async (_name, ctx) => {
      seen.push([...(ctx.mcpTools?.keys() ?? [])])
      return 'Done.'
    }
    expect(await run(graph([worker([CHECK]), worker()].map((n, i) => ({ ...n, id: `n${i}`, step: { ...n.step, name: `work${i}` } })), ['n0.out>n1.in']))).toEqual(ok)
    expect(seen).toEqual([[NAME], []])
  })

  it('gets the tool’s answer, and the run keeps each use', async () => {
    const answers = calls({ items: [ready] }, { items: [{ type: 'finding', value: {} }] }, { speed: 9 })
    expect(await run(graph([worker([CHECK])]))).toEqual(ok)
    expect(JSON.parse(answers[0])).toMatchObject({ passed: true, summary: 'Ready to start: 1' })
    expect(answers[1]).toMatch(/^Error: Item 1: /)
    // What it needs to do it right, which it is only told now
    expect(answers[1]).toContain('as JSON Schema: {')
    expect(answers[2]).toBe('Error: There is no setting "speed".')
    const uses = lastTry()?.toolUses
    expect(uses).toMatchObject([
      { tool: 'work-board-and-backlog', action: 'check-ready', result: { passed: true, summary: 'Ready to start: 1' } },
      { problem: expect.stringContaining('Item 1') as string },
      { problem: 'There is no setting "speed".' }
    ])
    expect(JSON.parse(uses?.[0].input ?? '')).toEqual({ items: [ready] })
  })

  it('is told about a file by its name, not in words that the file doesn’t have', async () => {
    writeFileSync(join(dir, 'station.circuit.yaml'), String(sampleFiles()[SAMPLE_CIRCUIT]))
    let answer = ''
    agentTurn = async (_name, ctx) => {
      answer = (await ctx.mcpTools?.get('schematic_editor_check_wiring')?.call({ file: 'station.circuit.yaml' }))?.content ?? ''
      return 'Done.'
    }
    expect(await run(graph([worker(['schematic-editor/check-wiring'])]))).toEqual(ok)
    expect(answer).toContain('LIGTH')
    expect(JSON.parse(answer)).toMatchObject({ summary: '2 warnings in the wiring', items: [{ type: 'circuit', value: { file: { path: 'station.circuit.yaml' } } }] })
    expect(answer).not.toContain('nets')
    // An item that another step passes on is shown as it is, with a warning
    const passed: PortItem = { type: 'circuit', value: { name: 'Station', file: { path: 'station.circuit.yaml' }, parts: [], nets: [] } }
    const { text: shown } = describeInputs({ ports: { in: [passed] }, ids: [] } as unknown as StepInputs)
    expect(shown).toContain('Read the file itself')
  })

  it('can’t start with a tool that Shopfloor doesn’t have', async () => {
    expect((await run(graph([worker(['work-board-and-backlog/fly'])]))).error).toContain('which Shopfloor doesn\'t have')
    expect(agent).not.toHaveBeenCalled()
  })

  describe('that needs a person', () => {
    const action = findToolAction(CHECK)?.action as { approval?: string }
    beforeEach(() => (action.approval = 'It costs money.'))
    afterEach(() => delete action.approval)
    const pause = (): Promise<string> =>
      vi.waitFor(() => {
        const { context_json: context } = db.prepare('SELECT context_json FROM run_pauses WHERE resolved_at IS NULL').get() as { context_json: string }
        return (JSON.parse(context) as { prompt: string }).prompt
      })

    it('waits, and runs once it is allowed', async () => {
      const answers = calls({ items: [ready] })
      const done = run(graph([worker([CHECK])]))
      expect(await pause()).toContain('It costs money.')
      expect(answers).toEqual([])
      resolveGate(runId, 'work', 'approve')
      expect(await done).toEqual(ok)
      expect(JSON.parse(answers[0])).toMatchObject({ passed: true })
    })

    it('tells the agent when it is not allowed', async () => {
      const answers = calls({ items: [ready] })
      const done = run(graph([worker([CHECK])]))
      await pause()
      resolveGate(runId, 'work', 'reject')
      expect(await done).toEqual(ok)
      expect(answers[0]).toMatch(/^Error: A person did not allow this/)
      expect(lastTry()?.toolUses).toMatchObject([{ problem: expect.stringContaining('did not allow') as string }])
    })

    it('no longer asks once the agent has given up waiting', async () => {
      agentTurn = async (_name, ctx) => {
        ctx.mcpTools?.get(NAME)?.call({ items: [ready] }).catch(() => undefined)
        await pause()
        return 'I went on without it.'
      }
      expect(await run(graph([worker([CHECK])]))).toEqual(ok)
      expect(db.prepare('SELECT COUNT(*) AS n FROM run_pauses WHERE resolved_at IS NULL').get()).toEqual({ n: 0 })
      expect(resolveGate(runId, 'work', 'approve')).toBeFalsy()
      expect(lastTry()?.toolUses).toBeUndefined()
    })

    it('waits in a tool’s own step too, which fails when it is not allowed', async () => {
      const step = node('check', { type: 'custom', name: 'check', exec: 'shopfloor tool work-board-and-backlog check-ready' })
      const done = run(graph([step]))
      expect(await pause()).toContain('Check that a task is ready')
      resolveGate(runId, 'check', 'reject')
      expect((await done).error).toContain('A person did not allow "Check that a task is ready"')
    })
  })
})

describe('items after a failure', () => {
  const failing = (body: string): GraphNode =>
    script('risky', body, {
      rules: [{ id: 'f', kind: 'fallback', tier: 'locked', governanceScope: 'both', fallbackEdgeId: 'risky.out>fix.in' }]
    })

  it('are the ones the failed command returned', async () => {
    const risky = failing("give({ out: [{ type: 'problem', value: 'bad wiring' }] }); process.exitCode = 1")
    expect(await run(graph([risky, script('fix', '')], ['risky.out>fix.in']))).toEqual(ok)
    expect(received('fix')).toEqual([{ in: [{ type: 'problem', value: 'bad wiring' }] }])
  })

  it.each(['out: []', "other: [{ value: 'x' }]"])('are the error when it returned { %s }', async (given) => {
    const risky = { ...failing(`give({ ${given} }); process.exitCode = 1`), outputPorts: [port('out'), port('other')] }
    const fix = script('fix', '', { inputPorts: [port('in', 'any', 1)] })
    expect(await run(graph([risky, fix], ['risky.out>fix.in']))).toEqual(ok)
    expect(received('fix')[0]['in'][0].value).toMatch(/exited with code 1/)
  })

  it('are the error and everything printed when it returned none', async () => {
    const risky = failing("console.log('2 tests failed'); console.error('stack trace'); process.exitCode = 1")
    expect(await run(graph([risky, script('fix', '')], ['risky.out>fix.in']))).toEqual(ok)
    const value = received('fix')[0]['in'][0].value as string
    expect(value).toMatch(/exited with code 1/)
    expect(value).toContain('2 tests failed')
    expect(value).toContain('stack trace')
  })
})

describe('a step where two ways meet again', () => {
  const pipeline = (exitCode: number): Pipeline => {
    const fallback: Rule = {
      id: 'f', kind: 'fallback', tier: 'locked', governanceScope: 'both', condition: { source: 'check' }, fallbackEdgeId: 'test.out>fix.in'
    }
    return graph(
      [script('test', `process.exitCode = ${exitCode}`, { rules: [fallback] }), script('fix', ''), script('polish', ''), script('ship', '')],
      ['test.out>fix.in', 'fix.out>polish.in', 'polish.out>ship.in', 'test.out>ship.in']
    )
  }

  it.each([
    [0, 0],
    [1, 1]
  ])('runs once, after the way that was taken (exit code %i)', async (exitCode, fixes) => {
    expect(await run(pipeline(exitCode))).toEqual(ok)
    expect(received('polish')).toHaveLength(fixes)
    expect(received('ship')).toHaveLength(1)
  })
})

describe('taking over a step that is running', () => {
  /** Runs far longer than the test, unless `quick` says it may end. */
  const slow = (): GraphNode =>
    script('slow', `if (!fs.existsSync(${JSON.stringify(join(dir, 'quick'))})) setTimeout(() => {}, 60000)`)
  const waiting = async (): Promise<void> => {
    await vi.waitFor(() => expect(received('slow')).toHaveLength(1), 10000)
    requestManualTakeover(runId, 'slow')
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith(IPC_CHANNELS.RUN_GATE_PENDING, expect.objectContaining({ kind: 'manual-takeover' })), 10000)
  }

  it('interrupts it, and records that a person did it', async () => {
    const result = run(graph([slow(), script('next', '')], ['slow.out>next.in']))
    await waiting()
    expect(resolveGate(runId, 'slow', 'human-resolved')).toBe(true)
    expect(await result).toEqual(ok)
    expect(received('slow')).toHaveLength(1)
    expect(received('next')).toHaveLength(1)
    expect(getWaveSteps(db, runId).map((s) => [s.stepName, s.status, s.doneBy])).toEqual([
      ['slow', 'blocked', undefined],
      ['slow', 'complete', 'person'],
      ['next', 'complete', undefined]
    ])
  }, 20000)

  it('starts it again when the person hands it back, and never as a failure', async () => {
    const passes: Rule = { id: 'p', kind: 'fallback', tier: 'locked', governanceScope: 'both', condition: { source: 'check' } }
    const result = run(graph([{ ...slow(), rules: [passes] }, script('next', '')], ['slow.out>next.in']))
    await waiting()
    writeFileSync(join(dir, 'quick'), '')
    resolveGate(runId, 'slow', 'approve')
    expect(await result).toEqual(ok)
    expect(received('slow')).toHaveLength(2)
    expect(received('next')).toHaveLength(1)
  }, 20000)
})

describe('rules on a step', () => {
  const grade = (more: Partial<Rule>): Rule => ({
    id: 'g', kind: 'fallback', tier: 'locked', governanceScope: 'both', text: 'Keep it simple',
    condition: { source: 'grade', dimension: 'quality', threshold: 'B' }, ...more
  })
  const writer = (rules: Rule[]): GraphNode => node('write', { type: 'invoke-model', name: 'write', model: 'ollama/x' }, { rules })
  /** The writer always says "done"; the grades come from `grades`, one for each time it is asked. */
  const grades = (...given: string[]): void => {
    agent.mockImplementation((name: string) =>
      name === 'grading' ? JSON.stringify([{ dimension: 'quality', grade: given.shift(), rationale: '' }]) : 'done'
    )
  }
  const asked = (name: string): number => agent.mock.calls.filter(([step]) => step === name).length

  it('about a grade stop the run when it is too low, and say why', async () => {
    grades('C')
    const result = await run(graph([writer([grade({})]), script('next', '')], ['write.out>next.in']))
    expect(result.status).toBe('failed')
    expect(result.error).toContain('Keep it simple')
    expect(received('next')).toEqual([])
  })

  it('about a grade let the run go on when it is good enough', async () => {
    grades('B')
    expect(await run(graph([writer([grade({})]), script('next', '')], ['write.out>next.in']))).toEqual(ok)
    expect(received('next')).toHaveLength(1)
  })

  it('never count as met when no grade came back', async () => {
    agent.mockImplementation((name: string) => (name === 'grading' ? '[]' : 'done'))
    const result = await run(graph([writer([grade({})])]))
    expect(result.error).toContain('could not be graded on quality')
  })

  it('try again first, and only then go another way', async () => {
    grades('C', 'C', 'C')
    const again = grade({ id: 'l', kind: 'loop', loopBackEdgeId: 'write.out>write.in', maxIterations: 2 })
    const giveUp = grade({ fallbackEdgeId: 'write.out>help.in' })
    const nodes = [writer([giveUp, again]), script('next', ''), script('help', '')]
    expect(await run(graph(nodes, ['write.out>write.in', 'write.out>next.in', 'write.out>help.in']))).toEqual(ok)
    expect(asked('write')).toBe(3)
    expect(received('help')).toHaveLength(1)
    expect(received('next')).toEqual([])
  })

  it('about a grade never hide that the step itself failed', async () => {
    const broken = script('broken', 'process.exitCode = 1', { rules: [grade({ tier: 'recommended' })] })
    const result = await run(graph([broken, script('next', '')], ['broken.out>next.in']))
    expect(result.error).toContain('exited with code 1')
    expect(received('next')).toEqual([])
  })

  it('that go back all count, not only the first', async () => {
    grades('C', 'A')
    const back: Partial<Rule> = { kind: 'loop', loopBackEdgeId: 'write.out>write.in', maxIterations: 1 }
    const passes = grade({ ...back, id: 'l1', condition: { source: 'check' } })
    expect(await run(graph([writer([passes, grade({ ...back, id: 'l2' })])], ['write.out>write.in']))).toEqual(ok)
    expect(asked('write')).toBe(2)
  })

  it('all count, not only the first', async () => {
    grades('F')
    const passes: Rule = { id: 'p', kind: 'fallback', tier: 'locked', governanceScope: 'both', condition: { source: 'check' } }
    expect((await run(graph([writer([passes, grade({})])]))).status).toBe('failed')
  })
})

describe('a rule about an exit code', () => {
  const exits = (expectedExitCode: number, more: Partial<Rule> = {}): Rule => ({
    id: 'e', kind: 'fallback', tier: 'locked', governanceScope: 'both', text: 'Exit well',
    condition: { source: 'exit-code', expectedExitCode }, ...more
  })
  const check = (code: number, rule: Rule, extra: Record<string, unknown> = {}): GraphNode => {
    const n = script('check', `process.exitCode = ${code}`, { rules: [rule] })
    return { ...n, step: { ...n.step, ...extra } }
  }
  const edges = ['check.out>next.in', 'check.out>help.in']
  const runCheck = (checking: GraphNode): Promise<{ status: string; error: string | null }> =>
    run(graph([checking, script('next', ''), script('help', '')], edges))
  const ran = (): string[] => ['next', 'help'].filter((id) => received(id).length > 0)

  it.each([
    [3, 3, 'next'],
    [0, 3, 'help'],
    [1, 0, 'help'],
    [0, 0, 'next']
  ])('decides where the run goes (code %i, asked for %i)', async (code, asked, goesTo) => {
    expect(await runCheck(check(code, exits(asked, { fallbackEdgeId: 'check.out>help.in' })))).toEqual(ok)
    expect(ran()).toEqual([goesTo])
  })

  it('counts also when the step carries on after errors', async () => {
    const rule = exits(0, { fallbackEdgeId: 'check.out>help.in' })
    expect(await runCheck(check(1, rule, { continue_on_error: true }))).toEqual(ok)
    expect(ran()).toEqual(['help'])
  })

  it('chooses between two ways', async () => {
    const rule = exits(2, { kind: 'branch', thenEdgeId: 'check.out>help.in', elseEdgeId: 'check.out>next.in' })
    expect(await runCheck(check(2, rule))).toEqual(ok)
    expect(ran()).toEqual(['next'])
  })

  it('counts a command that never exited as broken', async () => {
    const slow = script('check', 'setTimeout(() => {}, 60000)', { rules: [exits(0, { fallbackEdgeId: 'check.out>help.in' })] })
    expect(await runCheck({ ...slow, step: { ...slow.step, timeout: 1 } })).toEqual(ok)
    expect(ran()).toEqual(['help'])
  }, 20000)

  it('stops the run on a step without a command', async () => {
    agent.mockReturnValue('done')
    const write = node('write', { type: 'invoke-model', name: 'write', model: 'ollama/x' }, { rules: [exits(0)] })
    expect((await run(graph([write]))).error).toContain("doesn't run a command")
  })
})

describe('how strict a rule is', () => {
  const conditions: Array<[string, Rule['condition']]> = [
    ['a grade', { source: 'grade', dimension: 'quality', threshold: 'B' }],
    ['an exit code', { source: 'exit-code', expectedExitCode: 0 }]
  ]
  /** A step that breaks its rule, followed by another. */
  const broken = (condition: Rule['condition'], tier: Rule['tier']): Pipeline => {
    agent.mockReturnValue(JSON.stringify([{ dimension: 'quality', grade: 'D', rationale: '' }]))
    const rules: Rule[] = [{ id: 'r', kind: 'fallback', tier, governanceScope: 'both', condition }]
    const step =
      condition?.source === 'grade'
        ? node('check', { type: 'invoke-model', name: 'check', model: 'ollama/x' }, { rules })
        : script('check', 'process.exitCode = 1', { rules })
    return graph([step, script('next', '')], ['check.out>next.in'])
  }
  const asked = (): Promise<void> =>
    vi.waitFor(() => expect(send).toHaveBeenCalledWith(IPC_CHANNELS.RUN_GATE_PENDING, expect.objectContaining({ kind: 'rule-override' })), 10000)

  it.each(conditions)('locked: %s that breaks it stops the run without asking', async (_name, condition) => {
    expect((await run(broken(condition, 'locked'))).status).toBe('failed')
    expect(send).not.toHaveBeenCalledWith(IPC_CHANNELS.RUN_GATE_PENDING, expect.anything())
    expect(received('next')).toEqual([])
  })

  it.each(conditions)('recommended: %s that breaks it only warns', async (_name, condition) => {
    expect(await run(broken(condition, 'recommended'))).toEqual(ok)
    expect(send).toHaveBeenCalledWith(IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, expect.anything())
    expect(received('next')).toHaveLength(1)
  })

  it.each(conditions)('overridable: %s that breaks it needs a reason to go on', async (_name, condition) => {
    const result = run(broken(condition, 'overridable'))
    await asked()
    expect(resolveGate(runId, 'check', 'approve')).toBe(false)
    expect(resolveGate(runId, 'check', 'approve', { reason: 'Known problem' })).toBe(true)
    expect(await result).toEqual(ok)
    expect(db.prepare('SELECT reason FROM rule_overrides').all()).toEqual([{ reason: 'Known problem' }])
    expect(received('next')).toHaveLength(1)
  })
})

describe('items in a loop', () => {
  it('replace those of a side branch that joins the path again later', async () => {
    const nodes = [
      script('make', "give({ out: [{ type: 'text', value: 'draft ' + input.in.length }] })"),
      script('side', 'give({ out: input.in })'),
      script('away', ''),
      script('check', "give({ out: input.in }); process.exitCode = input.in[0].value === 'draft 1' ? 1 : 0", {
        rules: [loopRule('check.out>make.in')]
      }),
      script('join', '')
    ]
    const edges = ['make.out>side.in', 'make.out>away.in', 'make.out>check.in', 'check.out>make.in', 'side.out>join.in', 'check.out>join.in']
    expect(await run(graph(nodes, edges))).toEqual(ok)
    expect(received('join')).toEqual([{ in: [text('draft 2'), text('draft 2')] }])
    expect(received('away')).toHaveLength(1)
  })

  it('come from the new plan only when a planner runs again', async () => {
    agent.mockReturnValueOnce('{"tasks":[{"name":"old","dependsOn":[]}]}').mockReturnValue('no plan')
    const nodes = [
      node('plan', { type: 'invoke-model', name: 'plan', model: 'ollama/x', plannerOutput: true }),
      node('each', { type: 'per-item', name: 'each', subPipelineName: 'sub', waitForAll: true, plannerStepName: 'plan' }),
      script('check', "process.exitCode = input.in[0].value === 'old' ? 1 : 0", { rules: [loopRule('check.out>plan.in')] })
    ]
    const pipelines = {
      default: graph(nodes, ['plan.out>each.in', 'each.out>check.in', 'check.out>plan.in']),
      sub: graph([script('work', "give({ out: [{ value: input.in[0].value.name ?? input.in[0].value }] })")])
    }
    expect(await run(pipelines)).toEqual(ok)
    expect(received('work').map((ports) => ports['in'][0].value)).toEqual([{ name: 'old', title: 'old', dependsOn: [] }, 'no plan'])
  })

  it('bring the original input and only the latest feedback, and every step in the loop runs again', async () => {
    const nodes = [
      script('start', "give({ out: [{ type: 'text', value: 'brief' }] })"),
      script('make', "give({ out: [{ type: 'text', value: 'draft ' + (1 + input.in.length + (input.feedback?.[0].value ?? 0)) }] })", {
        inputPorts: [port('in'), port('feedback')]
      }),
      script('polish', 'give({ out: input.in })'),
      // Fails twice, then passes.
      script(
        'check',
        `const n = fs.readFileSync(__filename.replace('.cjs', '.log'), 'utf8').trim().split('\\n').length
give({ out: n < 3 ? [{ type: 'problem', value: n }] : input.in })
process.exitCode = n < 3 ? 1 : 0`,
        { rules: [loopRule('check.out>make.feedback')] }
      ),
      script('last', '')
    ]
    const edges = ['start.out>make.in', 'make.out>polish.in', 'polish.out>check.in', 'check.out>make.feedback', 'check.out>last.in']
    expect(await run(graph(nodes, edges))).toEqual(ok)

    const brief = [text('brief')]
    expect(received('make')).toEqual([
      { in: brief },
      { in: brief, feedback: [{ type: 'problem', value: 1 }] },
      { in: brief, feedback: [{ type: 'problem', value: 2 }] }
    ])
    expect(received('check')).toEqual([{ in: [text('draft 2')] }, { in: [text('draft 3')] }, { in: [text('draft 4')] }])
    expect(received('last')).toEqual([{ in: [text('draft 4')] }])
  })

  it('make a join inside the loop wait for new items from every branch', async () => {
    const pass = 'give({ out: input.in })'
    const nodes = [
      script('make', "give({ out: [{ type: 'text', value: 'try ' + input.in.length }] })"),
      script('b1', pass),
      script('b2', pass),
      script('join', "give({ out: [{ value: 'again' }] }); process.exitCode = input.in[0].value === 'try 1' ? 1 : 0", {
        rules: [loopRule('join.out>make.in')]
      })
    ]
    const edges = ['make.out>b1.in', 'make.out>b2.in', 'b1.out>join.in', 'b2.out>join.in', 'join.out>make.in']
    expect(await run(graph(nodes, edges))).toEqual(ok)
    expect(received('join')).toEqual([{ in: [text('try 1'), text('try 1')] }, { in: [text('try 2'), text('try 2')] }])
  })
})

describe('items at a per-item step', () => {
  const each = (extra: Record<string, unknown> = {}, nodeExtra: Partial<GraphNode> = {}): GraphNode =>
    node('each', { type: 'per-item', name: 'each', subPipelineName: 'sub', waitForAll: true, ...extra }, nodeExtra)

  it('go to one run each, and the results come back in the same order', async () => {
    const list = script('list', "give({ out: [3, 1, 2].map((value) => ({ type: 'number', value })) })")
    // The larger the number, the later it finishes.
    const work = script('work', "setTimeout(() => give({ out: [{ type: 'number', value: input.in[0].value * 10 }] }), input.in[0].value * 60)")
    const pipelines = {
      default: graph([list, each(), script('last', '')], ['list.out>each.in', 'each.out>last.in']),
      sub: graph([work])
    }
    expect(await run(pipelines)).toEqual(ok)
    expect(received('work').map((ports) => ports['in'][0].value).sort()).toEqual([1, 2, 3])
    expect(received('last')).toEqual([{ in: [30, 10, 20].map((value) => ({ type: 'number', value })) }])
  })

  it('start no runs when the list is empty', async () => {
    const pipelines = {
      default: graph([script('list', 'give({ out: [] })'), each()], ['list.out>each.in']),
      sub: graph([script('work', '')])
    }
    expect(await run(pipelines)).toEqual(ok)
    expect(received('work')).toEqual([])
  })

  it('pass straight on when it does not wait for its runs', async () => {
    const pipelines = {
      default: graph(
        [script('list', "give({ out: [{ value: 1 }, { value: 2 }] })"), each({ waitForAll: false }), script('last', '')],
        ['list.out>each.in', 'each.out>last.in']
      ),
      sub: graph([script('work', '')])
    }
    expect(await run(pipelines)).toEqual(ok)
    expect(received('last')[0]['in'].map((item) => item.value)).toEqual([1, 2])
    // The run doesn't end before they do.
    expect(received('work')).toHaveLength(2)
  })

  it('are the planner’s tasks when it follows a planner', async () => {
    const tasks = [{ name: 'b', dependsOn: ['a'] }, { name: 'a', dependsOn: [] }]
    agent.mockReturnValue(JSON.stringify({ tasks }))
    const plan = node('plan', { type: 'invoke-model', name: 'plan', model: 'ollama/x', plannerOutput: true })
    const pipelines = {
      default: graph([plan, each({ plannerStepName: 'plan' })], ['plan.out>each.in']),
      sub: graph([script('work', '')])
    }
    expect(await run(pipelines)).toEqual(ok)
    expect(received('work')).toEqual([
      { in: [{ type: 'task', value: { ...tasks[1], title: 'a' } }] },
      { in: [{ type: 'task', value: { ...tasks[0], title: 'b' } }] }
    ])
  })

  it('can be missing: a step that starts the pipeline runs once, and again on a retry', async () => {
    const first = each({}, { rules: [loopRule('each.out>each.in')] })
    const work = script('work', 'process.exitCode = input.in.length > 1 ? 0 : 1')
    const pipelines = {
      default: graph([first, script('last', '')], ['each.out>each.in', 'each.out>last.in']),
      sub: graph([work])
    }
    expect(await run(pipelines)).toEqual(ok)
    expect(received('work')).toHaveLength(2)
    expect(received('work')[1]['in'][0].value).toMatch(/exited with code 1/)
    expect(received('last')).toHaveLength(1)
  })

  it('come back from a sub-pipeline that stops at a join', async () => {
    const branch: Rule = {
      id: 'b',
      kind: 'branch',
      tier: 'overridable',
      governanceScope: 'both',
      condition: { source: 'check' },
      thenEdgeId: 'a.out>x.in',
      elseEdgeId: 'a.out>y.in'
    }
    const pipelines = {
      default: graph([each(), script('last', '', { inputPorts: [port('in', 'any', 1)] })], ['each.out>last.in']),
      sub: graph(
        [
          script('a', '', { rules: [branch] }),
          script('x', ''),
          script('y', "give({ out: [{ value: 'from y' }] })"),
          script('j', '', { inputPorts: [port('left', 'any', 1), port('right', 'any', 1)] })
        ],
        ['a.out>x.in', 'a.out>y.in', 'x.out>j.left', 'y.out>j.right']
      )
    }
    expect(await run(pipelines)).toEqual(ok)
    expect(received('last')).toEqual([{ in: [{ type: 'any', value: 'from y' }] }])
  })

  it('stay the same on a retry, with the feedback added to each run', async () => {
    const list = script('list', "give({ out: [{ value: 'x' }, { value: 'y' }] })")
    const check = script(
      'check',
      "give({ out: [{ type: 'text', value: 'why' }] })\nprocess.exitCode = input.in[0].value === 'first' ? 1 : 0",
      { rules: [loopRule('check.out>each.in')] }
    )
    const work = script('work', "give({ out: [{ type: 'text', value: input.in.length === 1 ? 'first' : 'second' }] })")
    const pipelines = {
      default: graph([list, each(), check], ['list.out>each.in', 'each.out>check.in', 'check.out>each.in']),
      sub: graph([work])
    }
    expect(await run(pipelines)).toEqual(ok)
    const seen = received('work').map((ports) => ports['in'].map((item) => item.value as string).join('+'))
    expect(seen.slice(0, 2).sort()).toEqual(['x', 'y'])
    expect(seen.slice(2).sort()).toEqual(['x+why', 'y+why'])
  })
})

describe('items a run starts with', () => {
  it('must have the right format', async () => {
    const entryPoints = [{ id: 'ep', kind: 'manual' as const, targetNodeId: 'first', defaultInputItems: [{ type: 'secret-ref', value: 'hunter2' }] }]
    const result = await run(graph([script('first', '')], [], { entryPoints }), { entryPointId: 'ep' })
    expect(result.error).toMatch(/starting items can't be used: a secret-ref item has the wrong format/)
  })

  it('go to the port that suits each one', async () => {
    const first = script('first', '', { inputPorts: [port('any'), port('pr', 'pr')] })
    const inputItems = [{ type: 'pr', value: 1 }, text('hi')]
    expect(await run(graph([first]), { inputItems })).toEqual(ok)
    expect(received('first')).toEqual([{ pr: [{ type: 'pr', value: 1 }], any: [text('hi')] }])
  })

  it('include the entry point’s own, and stay out of pipelines run inside this one', async () => {
    const entryPoints = [
      { id: 'ep', kind: 'manual' as const, targetNodeId: 'first', defaultInputItems: [text('default')] }
    ]
    const pipelines = {
      default: graph(
        [script('first', "give({ out: [{ value: 'made' }] })"), node('each', { type: 'per-item', name: 'each', subPipelineName: 'sub', waitForAll: true })],
        ['first.out>each.in'],
        { entryPoints }
      ),
      sub: graph([script('work', '')])
    }
    expect(await run(pipelines, { entryPointId: 'ep', inputItems: [text('given')] })).toEqual(ok)
    expect(received('first')).toEqual([{ in: [text('default'), text('given')] }])
    expect(received('work')).toEqual([{ in: [{ type: 'any', value: 'made' }] }])
  })

  it('are what a handoff passed on, also when the new run has to wait for a free slot', async () => {
    const made = join(dir, 'next.cjs')
    script('next', '')
    writeFileSync(
      join(dir, 'shopfloor.yaml'),
      JSON.stringify({
        version: 1,
        project: { name: 'p', output: { mode: 'local' } },
        pipelines: { default: { steps: [] }, next: { steps: [{ type: 'custom', name: 'next', exec: `node "${made}"` }] } }
      })
    )
    const nodes = [
      script('first', "give({ out: [{ type: 'pr', value: 9 }] })"),
      node('hand', { type: 'handoff', name: 'hand', targetPipelineName: 'next' })
    ]
    // The limit is one run at a time, so the second starts when the first ends.
    expect(await run(graph(nodes, ['first.out>hand.in']))).toEqual(ok)
    await vi.waitFor(() => expect(received('next')).toEqual([{ in: [{ type: 'pr', value: 9 }] }]), 5000)
    await vi.waitFor(() => {
      const open = db.prepare("SELECT COUNT(*) AS n FROM runs WHERE status NOT IN ('success', 'failed')").get()
      expect(open).toEqual({ n: 0 })
    }, 5000)
    await vi.waitFor(() => expect(send.mock.calls.filter(([ch]) => ch === IPC_CHANNELS.RUN_COMPLETED)).toHaveLength(2), 10000)
  }, 20000)
})

describe('parseReturnedItems', () => {
  const target = node('n', { type: 'custom', name: 'n', exec: '' }, { outputPorts: [port('a', 'text'), port('b')] })

  it('uses the port’s type for items without one', () => {
    expect(parseReturnedItems('\uFEFF{"a":[{"value":""}],"b":[{"type":"pr","value":3}]}', target)).toEqual({
      a: [text('')],
      b: [{ type: 'pr', value: 3 }]
    })
  })

  it.each([
    ['{', /not valid JSON/],
    ['[]', /must hold an object/],
    ['{"a":{}}', /must hold a list/],
    ['{"a":["x"]}', /needs a "value"/],
    ['{"a":[{"type":1,"value":1}]}', /not text/],
    ['{"a":[{"type":"image","value":1}]}', /takes "text" items, not "image"/],
    ['{"b":[{"type":"finding","value":{"title":"Loose wire"}}]}', /on port "b", a finding item has the wrong format: "severity" is missing/],
    ['{"b":[{"type":"pr","value":1,"version":2}]}', /newer Shopfloor/],
    ['{"b":[{"type":"pr","value":1,"version":"1"}]}', /not a whole number/]
  ])('refuses %s', (raw, message) => {
    expect(() => parseReturnedItems(raw, target)).toThrow(message)
  })
})

describe('describeInputs', () => {
  const inputs = (...items: PortItem[]): StepInputs => ({ ports: { in: items }, items, feedback: [], received: true })

  it('says nothing when there is nothing to show', () => {
    expect(describeInputs(inputs(text(' \n')))).toEqual({ text: '', images: [] })
  })

  it('attaches pictures as images instead of text', () => {
    const picture = { name: 'a.png', mediaType: 'image/png', base64Data: 'AAAA' }
    expect(describeInputs(inputs({ type: 'image', value: picture }))).toEqual({ text: '', images: [picture] })
  })

  it('shortens long items in the middle and leaves short ones whole', () => {
    const { text: shown } = describeInputs(inputs(text(`START${'x'.repeat(100_000)}END`), text('short one')))
    expect(shown.length).toBeLessThanOrEqual(16_000)
    expect(shown).toContain('STARTx')
    expect(shown).toContain('xEND')
    expect(shown).toMatch(/\[\d+ characters left out\]/)
    expect(shown).toContain('short one')
  })

  it.each([1, 50, 700, 5000])('stays within the limit with %i items, and says what is left out', (count) => {
    const { text: shown } = describeInputs(inputs(...Array.from({ length: count }, () => text('😀'.repeat(1000)))))
    expect(shown.length).toBeLessThanOrEqual(16_000)
    expect(shown).toMatch(count > 60 ? /\[\d+ more items left out\]$/ : /<\/item>$/)
    expect(encodeURIComponent(shown)).not.toBe('')
  })
})

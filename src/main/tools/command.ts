import { randomUUID } from 'crypto'
import { readFile, writeFile } from 'fs/promises'
import { parseArgs } from 'util'
import type { Port, PortItem } from '../../shared/pipeline-types'
import { itemName, itemProblem, type AttachedFrom, type TaskAttachment, type TaskItem } from '../../shared/item-types'
import { BUILT_TOOLS, findTool, toolCommand, type BuiltTool, type ToolAction, type ToolResult } from '../../shared/tools'
import { openNetwork, type AuthorizedNetwork } from '../authorized/network'
import { TOOL_ACTIONS, type OptionValues } from './actions'

// ---------------------------------------------------------------------------
// `shopfloor tool <name> <action>`. In a pipeline step, the runner names the
// files for items and for the result in the environment (ADR-015, ADR-018).
// By hand, the files are given as options.
// ---------------------------------------------------------------------------

/** 0: the check passed. 1: it failed. 2: it could not be done. */
export type ExitCode = 0 | 1 | 2

export interface CommandIo {
  env: NodeJS.ProcessEnv
  cwd: string
  print: (line: string) => void
  printError: (line: string) => void
  /** What an action prints while it works, which can end in the middle of a line. */
  write?: (text: string, to: 'stdout' | 'stderr') => void
}

const FILE_OPTIONS = {
  input: { type: 'string' },
  output: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }
} as const

export async function runToolCommand(argv: string[], io: CommandIo): Promise<ExitCode> {
  try {
    return await run(argv, io)
  } catch (err) {
    const problem = err instanceof Error ? err.message : String(err)
    // Apart from what the action itself printed as errors
    if (argv.includes('--json')) io.print(JSON.stringify({ problem }))
    else io.printError(problem)
    return 2
  }
}

async function run([toolId, actionId, ...rest]: string[], io: CommandIo): Promise<ExitCode> {
  if (toolId == null || toolId === 'list' || toolId === '--help' || toolId === '-h') {
    if (actionId === '--json') io.print(JSON.stringify(BUILT_TOOLS, null, 2))
    else BUILT_TOOLS.forEach((tool) => describeTool(tool).forEach(io.print))
    return 0
  }
  const tool = findTool(toolId)
  if (tool == null) throw new Error(`There is no tool "${toolId}". "shopfloor tool list" shows them all.`)
  if (actionId == null || actionId === '--help' || actionId === '-h') {
    describeTool(tool).forEach(io.print)
    return actionId == null ? 2 : 0
  }
  const action = tool.actions.find((a) => a.id === actionId)
  if (action == null) {
    throw new Error(`${tool.name} has no action "${actionId}". It has: ${tool.actions.map((a) => a.id).join(', ')}.`)
  }
  const runAction = TOOL_ACTIONS[`${tool.id}/${action.id}`]
  if (runAction == null) throw new Error(`"${toolCommand(tool.id, action.id)}" is not built yet.`)

  const { values } = parseArgs({
    args: rest,
    options: {
      ...FILE_OPTIONS,
      ...Object.fromEntries((action.options ?? []).map((o) => [o.name, { type: o.kind === 'flag' ? ('boolean' as const) : ('string' as const) }]))
    }
  })
  if (values.help === true) {
    describeAction(tool, action).forEach(io.print)
    return 0
  }

  const { env } = io
  // By hand, the person typing the command is the one who allows it
  if (action.approval != null && env['SHOPFLOOR_RUN_ID'] != null && env['SHOPFLOOR_APPROVED'] !== '1') {
    throw new Error(`A person has to allow this: ${action.approval} Use it as a step of its own, so that the run can ask.`)
  }
  const received = await readItems(values.input ?? env['SHOPFLOOR_INPUT_ITEMS_PATH'])
  const { items, tasks } = openTasks(received, await readTask(env['SHOPFLOOR_TASK_PATH']))
  const options = readOptions(action, values)
  const network = action.target != null ? await authorize(tool, action, String(options[action.target] ?? ''), io) : undefined
  const outcome = await runAction({ items, tasks, options, cwd: io.cwd, network, onOutput: (text) => io.write?.(text, values.json === true ? 'stderr' : 'stdout') })
  const made = outcome.items ?? []
  for (const item of made) {
    const problem = itemProblem(item)
    if (problem != null) throw new Error(`${tool.name} made something it can't pass on: ${problem}`)
  }

  const result: ToolResult = {
    tool: tool.id,
    action: action.id,
    passed: outcome.passed,
    summary: outcome.summary,
    measures: outcome.measures ?? []
  }
  const resultPath = env['SHOPFLOOR_RESULT_PATH']
  if (resultPath != null) await writeFile(resultPath, JSON.stringify(result))

  const returned = [...made, ...attachResults(tasks, made, tool, action, env)]
  const outputPath = values.output ?? env['SHOPFLOOR_OUTPUT_ITEMS_PATH']
  if (outputPath != null) {
    const { ports, left } = placeOnPorts(returned, readPorts(env['SHOPFLOOR_OUTPUT_PORTS']))
    await writeFile(outputPath, JSON.stringify(ports))
    // A result without a port of its own is still attached to the task
    const lost = tasks.length > 0 ? [] : [...new Set(left.map((i) => i.type))]
    if (lost.length > 0) io.print(`Not passed on, because the step has no output for it: ${lost.join(', ')}`)
  }

  if (values.json === true) io.print(JSON.stringify({ ...result, items: returned }, null, 2))
  else {
    io.print(`${result.passed ? 'Passed' : 'Failed'}: ${result.summary}`)
    for (const m of result.measures) io.print(`  ${m.ok === false ? '✗' : m.ok === true ? '✓' : '-'} ${m.name}: ${m.value}`)
  }
  return result.passed ? 0 : 1
}

/** Stops here, before the action starts, when it is aimed at something that isn't on the project's list. */
async function authorize(tool: BuiltTool, action: ToolAction, aim: string, { cwd, env }: CommandIo): Promise<AuthorizedNetwork> {
  const { SHOPFLOOR_PIPELINE: pipeline, SHOPFLOOR_STEP: step, SHOPFLOOR_RUN_ID: runId } = env
  const network = openNetwork(cwd, { tool: tool.name, action: action.name, pipeline, step, runId }, aim)
  await network.checkAim(aim)
  return network
}

function describeTool(tool: BuiltTool): string[] {
  return [`${tool.id}  ${tool.summary}`, ...tool.actions.map((a) => `  ${a.id}  ${a.summary}`)]
}

function describeAction(tool: BuiltTool, action: ToolAction): string[] {
  return [
    toolCommand(tool.id, action.id),
    action.summary,
    ...(action.options ?? []).map((o) => `  --${o.name}${o.kind === 'flag' ? '' : ` <${o.kind}>`}  ${o.summary}${o.required === true ? ' Required.' : ''}`),
    '  --input <file>  The items to work on, as JSON. A pipeline step gives them by itself.',
    '  --output <file>  Where to write the items it makes.',
    '  --json  Print the result and the items as JSON.'
  ]
}

function readOptions(action: ToolAction, values: Record<string, unknown>): OptionValues {
  const options: OptionValues = {}
  for (const option of action.options ?? []) {
    const value = values[option.name]
    if (value == null) {
      if (option.required === true) throw new Error(`"${action.id}" needs --${option.name}: ${option.summary}`)
      continue
    }
    if (option.kind !== 'number') options[option.name] = value as string | boolean
    else {
      const number = Number(value)
      if (String(value).trim() === '' || !Number.isFinite(number)) throw new Error(`--${option.name} must be a number, not "${String(value)}".`)
      options[option.name] = number
    }
  }
  return options
}

/** Reads a list of items, or items by port as a pipeline step gets them. */
async function readItems(path: string | undefined): Promise<PortItem[]> {
  if (path == null) return []
  const parsed: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
  const items: unknown[] = Array.isArray(parsed) ? parsed : Object.values(parsed as Record<string, unknown[]>).flat()
  return items.map((entry) => {
    const item = entry as PortItem
    if (typeof item !== 'object' || item == null || typeof item.type !== 'string') throw new Error('Every item it receives needs a "type" and a "value".')
    const problem = itemProblem(item)
    if (problem != null) throw new Error(`It received something it can't use: ${problem}`)
    return item
  })
}

async function readTask(path: string | undefined): Promise<TaskItem | null> {
  return path == null ? null : ((JSON.parse(await readFile(path, 'utf8')) as PortItem).value as TaskItem)
}

/** Separates the tasks from the other items, and takes out what is attached to them. */
function openTasks(received: PortItem[], own: TaskItem | null): { items: PortItem[]; tasks: TaskItem[] } {
  const tasks: TaskItem[] = []
  for (const { value } of received.filter((item) => item.type === 'task')) {
    const task = value as TaskItem
    // Branches that join again each bring the same task, with results of their own
    const same = tasks.findIndex((t) => t.id != null && t.id === task.id)
    if (same === -1) tasks.push(task)
    else tasks[same] = withAttachments(tasks[same], task.attachments ?? [])
  }
  if (tasks.length === 0 && own != null) tasks.push(own)

  const items = received.filter((item) => item.type !== 'task')
  const seen = new Set(items.map((item) => JSON.stringify([item.type, item.value])))
  for (const { item } of tasks.flatMap((task) => task.attachments ?? [])) {
    const key = JSON.stringify([item.type, item.value])
    if (!seen.has(key)) items.push(item)
    seen.add(key)
  }
  return { items, tasks }
}

function withAttachments(task: TaskItem, more: TaskAttachment[]): TaskItem {
  const byId = new Map([...(task.attachments ?? []), ...more].map((a) => [a.id, a]))
  return byId.size === 0 ? task : { ...task, attachments: [...byId.values()] }
}

/** The tasks as they go on: all they had, plus what was made here on the first of them. */
function attachResults(tasks: TaskItem[], made: PortItem[], tool: BuiltTool, action: ToolAction, env: NodeJS.ProcessEnv): PortItem[] {
  const { SHOPFLOOR_RUN_ID: runId, SHOPFLOOR_STEP: step, SHOPFLOOR_STEP_KEY: key, SHOPFLOOR_PIPELINE: pipeline } = env
  const from: AttachedFrom = {
    tool: tool.name,
    madeBy: pipeline != null ? `the ${pipeline} pipeline` : 'you',
    at: new Date().toISOString(),
    ...(runId != null ? { runId } : {}),
    ...(step != null ? { step } : {})
  }
  const attachments = made
    .filter((item) => item.type !== 'task')
    // The same step in the same run replaces what it made on an earlier try
    .map((item, i) => ({ id: [key ?? `${randomUUID()}/${tool.id}`, action.id, i].join('/'), name: itemName(item), item, from }))
  return tasks.map((task, i) => ({ type: 'task', value: i === 0 ? withAttachments(task, attachments) : task }))
}

type OutputPort = Pick<Port, 'id' | 'type' | 'allowsMixedTypes'>

function readPorts(json: string | undefined): OutputPort[] {
  return json == null ? [{ id: 'out', type: 'any', allowsMixedTypes: true }] : (JSON.parse(json) as OutputPort[])
}

/** Puts each item on the port made for its type, or else on one that takes anything. */
export function placeOnPorts(items: PortItem[], ports: OutputPort[]): { ports: Record<string, PortItem[]>; left: PortItem[] } {
  // Every port is named, so that a step after this one isn't left waiting
  const placed: Record<string, PortItem[]> = Object.fromEntries(ports.map((p) => [p.id, []]))
  const left: PortItem[] = []
  for (const item of items) {
    const port = ports.find((p) => p.type === item.type) ?? ports.find((p) => p.type === 'any' || p.allowsMixedTypes)
    if (port == null) left.push(item)
    else placed[port.id].push(item)
  }
  return { ports: placed, left }
}

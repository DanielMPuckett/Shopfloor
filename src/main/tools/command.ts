import { readFile, writeFile } from 'fs/promises'
import { parseArgs } from 'util'
import type { Port, PortItem } from '../../shared/pipeline-types'
import { itemProblem } from '../../shared/item-types'
import { BUILT_TOOLS, findTool, toolCommand, type BuiltTool, type ToolAction, type ToolResult } from '../../shared/tools'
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
    io.printError(err instanceof Error ? err.message : String(err))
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
  const items = await readItems((values.input) ?? env['SHOPFLOOR_INPUT_ITEMS_PATH'])
  const outcome = await runAction({ items, options: readOptions(action, values), cwd: io.cwd })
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

  const outputPath = (values.output) ?? env['SHOPFLOOR_OUTPUT_ITEMS_PATH']
  if (outputPath != null) {
    const { ports, left } = placeOnPorts(made, readPorts(env['SHOPFLOOR_OUTPUT_PORTS']))
    await writeFile(outputPath, JSON.stringify(ports))
    if (left.length > 0) io.print(`Not passed on, because the step has no output for it: ${[...new Set(left.map((i) => i.type))].join(', ')}`)
  }

  if (values.json === true) io.print(JSON.stringify({ ...result, items: made }, null, 2))
  else {
    io.print(`${result.passed ? 'Passed' : 'Failed'}: ${result.summary}`)
    for (const m of result.measures) io.print(`  ${m.ok === false ? '✗' : m.ok === true ? '✓' : '-'} ${m.name}: ${m.value}`)
  }
  return result.passed ? 0 : 1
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

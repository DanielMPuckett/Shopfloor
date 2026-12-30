import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import type { PortItem } from '../../shared/pipeline-types'
import type { McpTool, McpToolInputSchema } from '../../shared/provider-types'
import type { AgentToolUse } from '../../shared/ipc-types'
import { isKnownItemType, itemFormat, itemProblem } from '../../shared/item-types'
import { findToolAction, toolAccessProblem, type BuiltTool, type ToolAction, type ToolOption } from '../../shared/tools'
import type { AuthorizedTarget } from '../../shared/authorized-targets'
import { findTargetsFolder, readTargets } from '../authorized/store'
import { runTool } from './run-tool'

// ---------------------------------------------------------------------------
// Shopfloor's tools for an agent. Its step names the actions it may use, and it
// is only ever told about those. Each use goes through the same command as a
// pipeline step, waits for a person if the action needs one, and is recorded.
// ---------------------------------------------------------------------------

export interface AgentToolContext {
  /** What the step received. A tool gets it without the agent having to copy it. */
  received: PortItem[]
  /** The run's own task, as it is at that moment. */
  task: () => PortItem | null
  env: { runId: string; pipelineName: string; stepName: string; stepKey: string }
  cwd: string
  signal?: AbortSignal
  /** Waits for a person. False when they refuse. */
  approve: (question: string) => Promise<boolean>
  /** Variables with what only the app can tell the tool. */
  findings?: (action: string, items: PortItem[]) => Promise<Record<string, string>>
  onUse: (use: AgentToolUse) => void
  onItems: (items: PortItem[]) => void
}

/** Room for a tool's answer in a model with a small context. */
const MAX_ANSWER = 16_000
const MAX_RECORD = 20_000

/** Tool names may have 64 characters, and Claude puts "mcp__shopfloor__" in front. */
const MAX_NAME = 48

export function agentToolName(tool: BuiltTool, action: ToolAction): string {
  // Codex turns every "-" into "_" itself, so the name is the same everywhere without them
  return `${tool.id.slice(0, MAX_NAME - 1 - action.id.length)}_${action.id}`.replaceAll('-', '_')
}

/** The tools for the named actions (`tool/action`), by the name the model calls them. */
export function agentTools(names: readonly string[], context: AgentToolContext): Map<string, McpTool> {
  let count = 0
  // One at a time: a run can only wait for one answer of a step, and two tools could change the same file
  let last: Promise<unknown> = Promise.resolve()

  const tools = new Map<string, McpTool>()
  for (const name of new Set(names)) {
    const problem = toolAccessProblem(name)
    if (problem != null) throw new Error(problem)
    const found = findToolAction(name)
    if (found == null) continue
    const { tool, action } = found
    tools.set(agentToolName(tool, action), {
      name: agentToolName(tool, action),
      description: describe(tool, action, context.cwd),
      inputSchema: inputSchema(tool, action),
      call: (args) => {
        const turn = last.then(async () => ({ content: await use(tool, action, args, context, ++count) }))
        last = turn.catch(() => undefined)
        return turn
      }
    })
  }
  return tools
}

async function use(tool: BuiltTool, action: ToolAction, args: Record<string, unknown>, context: AgentToolContext, count: number): Promise<string> {
  context.signal?.throwIfAborted()
  // `cwd` is added to every call by the runner. It is not the agent's to choose.
  const { cwd: _, ...asked } = args
  const input = JSON.stringify(asked, null, 2)
  const record = (outcome: Pick<AgentToolUse, 'result' | 'problem'>): void =>
    context.onUse({ tool: tool.id, action: action.id, input: input.length > MAX_RECORD ? `${input.slice(0, MAX_RECORD)}…` : input, at: new Date().toISOString(), ...outcome })
  const refuse = (problem: string): string => {
    record({ problem })
    return `Error: ${problem}`
  }

  const { items = [], ...options } = asked
  const given = readItems(items)
  if (typeof given === 'string') return refuse(given)
  if (action.approval != null) {
    const wants = Object.entries(options).map(([name, value]) => `${name}: ${String(value)}`)
    const question = [`The agent wants to use ${tool.name}: ${action.name}.`, action.approval, ...wants].join('\n')
    if (!(await context.approve(question))) return refuse('A person did not allow this. Carry on without it, or say why it is needed.')
  }

  let findings: Record<string, string>
  try {
    findings = (await context.findings?.(`${tool.id}/${action.id}`, [...context.received, ...given])) ?? {}
  } catch (err) {
    return refuse(err instanceof Error ? err.message : String(err))
  }

  const { env } = context
  const folder = await mkdtemp(join(tmpdir(), 'shopfloor-agent-tool-'))
  try {
    const [inputPath, taskPath, outputPath] = ['input.json', 'task.json', 'output.json'].map((file) => join(folder, file))
    const task = context.task()
    await writeFile(inputPath, JSON.stringify({ in: [...context.received, ...given] }))
    if (task != null) await writeFile(taskPath, JSON.stringify(task))
    const done = await runTool(tool, action, options, {
      cwd: context.cwd,
      signal: context.signal,
      env: {
        ...findings,
        SHOPFLOOR_INPUT_ITEMS_PATH: inputPath,
        SHOPFLOOR_OUTPUT_ITEMS_PATH: outputPath,
        ...(task != null ? { SHOPFLOOR_TASK_PATH: taskPath } : {}),
        SHOPFLOOR_RUN_ID: env.runId,
        SHOPFLOOR_PIPELINE: env.pipelineName,
        SHOPFLOOR_STEP: env.stepName,
        SHOPFLOOR_STEP_KEY: `${env.stepKey}/agent-tool/${count}`,
        SHOPFLOOR_APPROVED: '1'
      }
    })
    context.signal?.throwIfAborted()
    if ('problem' in done) return refuse(done.problem)
    context.onItems(done.items)
    record({ result: done.result })
    const { passed, summary, measures } = done.result
    // The task comes back with everything attached to it. The agent only needs what is new.
    const answer = JSON.stringify({ passed, summary, measures, items: done.items.filter((item) => item.type !== 'task').map(withoutCopy) })
    return answer.length <= MAX_ANSWER ? answer : `${answer.slice(0, MAX_ANSWER)}\n(The rest is left out. The complete items are attached to the task.)`
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/**
 * A long item about a file of the project, such as a circuit, only names it. Small models took what the item
 * said for the text of the file, and tried to change words that aren't there.
 */
function withoutCopy(item: PortItem): PortItem {
  const { name, file } = (item.value ?? {}) as { name?: unknown; file?: { in?: unknown } }
  if (file == null || file.in === 'data' || JSON.stringify(item.value).length < 500) return item
  return { type: item.type, value: { name, file } }
}

function readItems(items: unknown): PortItem[] | string {
  if (!Array.isArray(items)) return '"items" must be a list.'
  for (const [i, item] of items.entries()) {
    const { type, value } = (item ?? {}) as { type?: unknown; value?: unknown }
    const problem = typeof type !== 'string' || value === undefined ? 'needs "type" and "value"' : itemProblem({ type, value })
    if (problem != null) {
      const format = typeof type === 'string' && isKnownItemType(type) ? ` The format of a ${type} item, as JSON Schema: ${JSON.stringify(itemFormat(type))}` : ''
      return `Item ${i + 1}: ${problem.replace(/\.$/, '')}.${format}`
    }
  }
  return items as PortItem[]
}

/** What a person allowed, so that the agent doesn't have to find out by being refused. */
function targetsInWords(cwd: string): string {
  const folder = findTargetsFolder(cwd)
  const list = folder != null ? readTargets(folder) : null
  if (list == null) return 'It is refused for now: a person has to name the authorized targets in the project settings first.'
  const names = (entries: AuthorizedTarget[]): string => entries.map((e) => e.target).join(', ')
  return [
    `It only works on what a person authorized, from ${list.from} to ${list.to}: ${names(list.targets)}.`,
    ...(list.except.length > 0 ? [`Leave alone: ${names(list.except)}.`] : []),
    ...(list.rules !== '' ? [`Rules: ${list.rules}`] : [])
  ].join(' ')
}

function describe(tool: BuiltTool, action: ToolAction, cwd: string): string {
  return [
    `${tool.name}: ${action.name}. ${action.summary}`,
    'It gets what this step received and the task, so only pass items you made yourself.',
    ...(action.target != null ? [targetsInWords(cwd)] : []),
    ...(action.approval != null ? ['A person has to allow each use, which can take long.'] : [])
  ].join(' ')
}

const OPTION_TYPE: Record<ToolOption['kind'], string> = { text: 'string', number: 'number', flag: 'boolean' }

function inputSchema(tool: BuiltTool, action: ToolAction): McpToolInputSchema {
  const options = action.options ?? []
  const types = ['task', ...tool.accepts].filter(isKnownItemType)
  // Their formats are long, and most uses pass no items: a model on the person's own computer reads and thinks
  // about each for minutes. So an agent gets the format of a type once it makes a wrong one.
  const known = tool.accepts.includes('any') ? {} : { enum: types }
  const item = { type: 'object', properties: { type: { type: 'string', ...known }, value: {} }, required: ['type', 'value'] }
  return {
    type: 'object',
    properties: {
      ...Object.fromEntries(options.map((o) => [o.name, { type: OPTION_TYPE[o.kind], description: o.summary }])),
      items: { type: 'array', description: 'Items you made for it, besides what the step received', items: item }
    },
    required: options.filter((o) => o.required === true).map((o) => o.name)
  }
}

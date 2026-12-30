import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { z } from 'zod'
import type { GraphNode, Port, PortItem } from '../../shared/pipeline-types'
import { canBeText, itemProblem, linkedFiles, type TaskItem } from '../../shared/item-types'
import { arePortTypesCompatible } from '../../shared/pipeline-graph'
import type { RunContextImage } from '../../shared/provider-types'
import type { ToolResult } from '../../shared/tools'

const toolResult = z.object({
  tool: z.string(),
  action: z.string(),
  passed: z.boolean(),
  summary: z.string(),
  measures: z.array(z.object({ name: z.string(), value: z.union([z.string(), z.number()]), ok: z.boolean().optional() }))
}) satisfies z.ZodType<ToolResult>

// ---------------------------------------------------------------------------
// The items a pipeline step receives and returns (ADR-015). `runGraph` in
// runner.ts decides when items move; this module decides what they look like
// on a port, in a command's files and in an agent's prompt.
// ---------------------------------------------------------------------------

export interface StepInputs {
  /** Everything the step received, by input port id. */
  ports: Record<string, PortItem[]>
  /** The items to work on: what `ports` holds, without `feedback`. */
  items: PortItem[]
  /** Items a loop rule sent back, saying what the last try got wrong. */
  feedback: PortItem[]
  /** False when no items were ever sent to the step, as opposed to an empty list. Feedback doesn't count. */
  received: boolean
}

export type StepOutput =
  /** The step's own words: an agent's reply or what a command printed. */
  | { kind: 'text'; text: string; failed?: boolean }
  /** Items the step didn't make itself, such as those a human gate let through. */
  | { kind: 'items'; items: PortItem[] }
  /**
   * Items a command returned by port. A port it left out gets none, unless the
   * command failed: then `failure` says why, so the step handling it isn't left
   * without anything.
   */
  | { kind: 'ports'; ports: Record<string, PortItem[]>; failure?: string }

/** What leaves a step through one of its output ports. */
export function itemsOnPort(output: StepOutput, portId: string, port: Port | undefined): PortItem[] {
  if (output.kind === 'ports') {
    const items = output.ports[portId] ?? []
    if (items.length > 0 || output.failure == null) return items
    return itemsOnPort({ kind: 'text', text: output.failure, failed: true }, portId, port)
  }
  if (output.kind === 'text') {
    // The port's declared type is the author saying what the step's text is,
    // for example `pr` for a command that prints a pull request's address.
    const type = port == null || port.type === 'any' ? 'text' : port.type
    if (canBeText(type)) return [{ type, value: output.text }]
    // What went wrong must reach the step that handles it, whatever the port was for.
    return output.failed === true || port?.allowsMixedTypes === true ? [{ type: 'text', value: output.text }] : []
  }
  if (port == null || port.allowsMixedTypes) return output.items
  const matching = output.items.filter((item) => arePortTypesCompatible(item.type, port.type))
  // A gate must not swallow items because its ports were typed loosely.
  return matching.length > 0 ? matching : output.items
}

/** Everything a step returned, once: the result of a pipeline that ends with it. */
export function allItems(output: StepOutput, node: GraphNode): PortItem[] {
  if (output.kind === 'ports') return Object.values(output.ports).flat()
  if (output.kind === 'items') return output.items
  return itemsOnPort(output, node.outputPorts[0]?.id ?? '', node.outputPorts[0])
}

/**
 * Throws when a step only has words to return, and none of its ports can hold
 * them: a circuit can't be made out of an agent's reply.
 */
export function refuseTextForOtherTypes(output: StepOutput, node: GraphNode): void {
  if (output.kind !== 'text' || node.outputPorts.length === 0 || node.outputPorts.some((p) => p.allowsMixedTypes || canBeText(p.type))) return
  const types = [...new Set(node.outputPorts.map((p) => p.type))].join(' or ')
  throw new Error(`Step "${node.name}" should return ${types} items, but it only returned text.`)
}

/** The input port that suits an item best: its own type, then any type, then the first one. */
export function portForItem(node: GraphNode, item: PortItem): Port | undefined {
  return (
    node.inputPorts.find((p) => p.type === item.type) ??
    node.inputPorts.find((p) => p.type === 'any' || p.allowsMixedTypes) ??
    node.inputPorts[0]
  )
}

/** Passes a step's input on. With no input there is still a result to report, so `text` is sent. */
export function passOn(inputs: StepInputs, text: string): StepOutput {
  const items = [...inputs.items, ...inputs.feedback]
  return items.length > 0 ? { kind: 'items', items } : { kind: 'text', text }
}

// ---------------------------------------------------------------------------
// Commands: items are exchanged through two JSON files, so size and quoting
// are never a problem. They live outside the worktree, which is committed at
// the end of a run and shared by per-item runs working side by side.
// ---------------------------------------------------------------------------

export interface ItemFiles {
  env: Record<string, string>
  /** The items the command returned, or undefined if it wrote no file. Throws if the file is wrong. */
  read(): Promise<Record<string, PortItem[]> | undefined>
  /** What a `shopfloor tool` command measured, or undefined if the command wrote no such thing. */
  readResult(): Promise<ToolResult | undefined>
  remove(): Promise<void>
}

/** The run a command belongs to, which `shopfloor tool` writes on what it makes. */
export interface CommandRun {
  /** The run's own task as it is now, for a tool that comes after steps that don't pass it on. */
  task: PortItem | null
  runId: string
  pipelineName: string
  /** The step and the item it works on, the same on every try. */
  stepKey: string
}

/** `parent` is for a command that can't see the temporary folder. */
export async function createItemFiles(node: GraphNode, inputs: StepInputs, run: CommandRun, parent = tmpdir()): Promise<ItemFiles> {
  await mkdir(parent, { recursive: true })
  const dir = await mkdtemp(join(parent, 'shopfloor-items-'))
  const inputPath = join(dir, 'input.json')
  const outputPath = join(dir, 'output.json')
  const resultPath = join(dir, 'result.json')
  const taskPath = join(dir, 'task.json')
  await writeFile(inputPath, JSON.stringify(inputs.ports))
  if (run.task != null) await writeFile(taskPath, JSON.stringify(run.task))

  return {
    env: {
      SHOPFLOOR_INPUT_ITEMS_PATH: inputPath,
      SHOPFLOOR_OUTPUT_ITEMS_PATH: outputPath,
      SHOPFLOOR_RESULT_PATH: resultPath,
      ...(run.task != null ? { SHOPFLOOR_TASK_PATH: taskPath } : {}),
      SHOPFLOOR_RUN_ID: run.runId,
      SHOPFLOOR_PIPELINE: run.pipelineName,
      SHOPFLOOR_STEP: node.name,
      SHOPFLOOR_STEP_KEY: run.stepKey,
      // A tool doesn't know the step it runs in, so it is told where its items can go
      SHOPFLOOR_OUTPUT_PORTS: JSON.stringify(node.outputPorts.map(({ id, type, allowsMixedTypes }) => ({ id, type, allowsMixedTypes })))
    },
    async read() {
      let raw: string
      try {
        const bytes = await readFile(outputPath)
        // Windows PowerShell 5 writes UTF-16 unless told otherwise.
        raw = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw err
      }
      return parseReturnedItems(raw, node)
    },
    async readResult() {
      const raw = await readFile(resultPath, 'utf8').catch(() => null)
      if (raw == null) return undefined
      try {
        return toolResult.parse(JSON.parse(raw))
      } catch {
        // The step's exit code and items still count
        return undefined
      }
    },
    async remove() {
      // A leftover temp folder is harmless; failing a finished step is not.
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

/** Checks a command's returned items against the ports its step declares. */
export function parseReturnedItems(raw: string, node: GraphNode): Record<string, PortItem[]> {
  const fail = (problem: string): never => {
    throw new Error(`Step "${node.name}" returned items Shopfloor can't use: ${problem}`)
  }

  let parsed: unknown
  try {
    // Windows PowerShell 5 also starts files with a byte order mark.
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch (err) {
    return fail(`the file is not valid JSON (${err instanceof Error ? err.message : String(err)}).`)
  }
  if (!isRecord(parsed)) return fail('the file must hold an object with a list of items for each output port.')

  const ports: Record<string, PortItem[]> = {}
  for (const [portId, list] of Object.entries(parsed)) {
    const port = node.outputPorts.find((p) => p.id === portId)
    if (port == null) {
      return fail(`there is no output port "${portId}". Its output ports: ${node.outputPorts.map((p) => p.id).join(', ')}.`)
    }
    if (!Array.isArray(list)) return fail(`port "${portId}" must hold a list.`)
    ports[portId] = list.map((entry: unknown): PortItem => {
      if (!isRecord(entry) || !('value' in entry)) return fail(`every item on port "${portId}" needs a "value".`)
      const type = entry['type'] ?? port.type
      if (typeof type !== 'string') return fail(`an item on port "${portId}" has a "type" that is not text.`)
      if (!port.allowsMixedTypes && !arePortTypesCompatible(type, port.type)) {
        return fail(`port "${portId}" takes "${port.type}" items, not "${type}".`)
      }
      const version = entry['version']
      if (version !== undefined && !(Number.isInteger(version) && (version as number) > 0)) {
        return fail(`an item on port "${portId}" has a "version" that is not a whole number.`)
      }
      const item: PortItem = { type, value: entry['value'], ...(version !== undefined ? { version: version as number } : {}) }
      const problem = itemProblem(item)
      if (problem != null) return fail(`on port "${portId}", ${problem}`)
      return item
    })
  }
  return ports
}

// ---------------------------------------------------------------------------
// Agents: items become part of the prompt.
// ---------------------------------------------------------------------------

// Leaves a model with a small context, such as a local one, room to work.
const MAX_PROMPT_CHARS = 16_000
// Once there are too many items to show each of them this much, the rest are
// left out instead of shortening all of them to nothing.
const MIN_ITEM_CHARS = 200
const CUT_NOTE_CHARS = 40

function isImage(value: unknown): value is RunContextImage {
  return (
    isRecord(value) &&
    typeof value['name'] === 'string' &&
    typeof value['mediaType'] === 'string' &&
    typeof value['base64Data'] === 'string'
  )
}

/** Cuts the middle, because a log's first and last lines say the most. */
function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text
  const half = Math.max(0, Math.floor((limit - CUT_NOTE_CHARS) / 2))
  // Don't leave half of a character such as an emoji at the cut.
  const start = text.slice(0, half).replace(/[\uD800-\uDBFF]$/, '')
  const end = text.slice(text.length - half).replace(/^[\uDC00-\uDFFF]/, '')
  return `${start}\n[${text.length - start.length - end.length} characters left out]\n${end}`
}

/**
 * A task as an agent sees it. Every prompt already starts with the run's own
 * task, and an attached item that also came by itself is shown only once.
 */
function taskForPrompt(item: PortItem, all: PortItem[], ownTaskId: string | undefined): unknown {
  if (itemProblem(item) != null) return item.value
  const { id, attachments = [], ...task } = item.value as TaskItem
  const alone = new Set(all.filter((other) => other.type !== 'task').map((other) => JSON.stringify(other.value)))
  const own = id != null && id === ownTaskId
  const shown = attachments.map((a) => ({
    name: a.name,
    type: a.item.type,
    from: a.from.tool,
    ...(alone.has(JSON.stringify(a.item.value)) ? {} : { value: a.item.value })
  }))
  if (own && shown.length === 0) return task.doneWhen != null ? { doneWhen: task.doneWhen } : null
  const { title, description, ...rest } = task
  return { ...(own ? rest : { title, description, ...rest }), ...(shown.length > 0 ? { attached: shown } : {}) }
}

/** What an agent step is shown of its input. `text` is empty when there is nothing to show. */
export function describeInputs(inputs: StepInputs, ownTaskId?: string): { text: string; images: RunContextImage[] } {
  const images: RunContextImage[] = []
  const parts: Array<{ open: string; body: string }> = []
  const all = Object.values(inputs.ports).flat()

  for (const [port, items] of Object.entries(inputs.ports)) {
    for (const item of items) {
      const { type } = item
      const value = type === 'task' ? taskForPrompt(item, all, ownTaskId) : item.value
      if (value == null) continue
      if (isImage(value)) {
        images.push({ name: value.name, mediaType: value.mediaType, base64Data: value.base64Data })
        continue
      }
      const body = typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? '')
      // A NUL can't be passed on a command line.
      const clean = body.replaceAll('\0', '').trim()
      if (clean !== '') parts.push({ open: `<item port="${port}" type="${type}">`, body: clean })
    }
  }
  if (parts.length === 0) return { text: '', images }

  const aboutFile = all.some((item) => item.type !== 'file' && linkedFiles(item).length > 0)
  const heading = `Input from earlier steps:${aboutFile ? ' (An item about a file describes it in other words than the file has. Read the file itself before you change it.)' : ''}`
  const close = '</item>'
  // Kept free for the heading and the note about items left out.
  let left = MAX_PROMPT_CHARS - 100 - heading.length
  const shown: typeof parts = []
  for (const part of parts) {
    const wrapper = part.open.length + close.length + 3
    const least = wrapper + Math.min(part.body.length, MIN_ITEM_CHARS)
    if (least > left) break
    left -= least
    shown.push(part)
  }

  // Every item shown has its minimum. Share out what is left, shortest first,
  // so that short items leave the space they don't need to the long ones.
  const limits = new Map<object, number>()
  const shortestFirst = [...shown].sort((a, b) => a.body.length - b.body.length)
  shortestFirst.forEach((part, i) => {
    const least = Math.min(part.body.length, MIN_ITEM_CHARS)
    const extra = Math.min(part.body.length - least, Math.floor(left / (shortestFirst.length - i)))
    limits.set(part, least + extra)
    left -= extra
  })

  const lines = [heading, ...shown.map((p) => `${p.open}\n${shorten(p.body, limits.get(p) ?? 0)}\n${close}`)]
  if (shown.length < parts.length) lines.push(`[${parts.length - shown.length} more items left out]`)
  return { text: lines.join('\n'), images }
}

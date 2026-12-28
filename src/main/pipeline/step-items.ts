import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import type { GraphNode, Port, PortItem } from '../../shared/pipeline-types'
import { arePortTypesCompatible } from '../../shared/pipeline-graph'
import type { RunContextImage } from '../../shared/provider-types'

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
  /** False when nothing was ever sent to the step, as opposed to an empty list. */
  received: boolean
}

export type StepOutput =
  /** The step's own words: an agent's reply or what a command printed. */
  | { kind: 'text'; text: string }
  /** Items the step didn't make itself, such as those a human gate let through. */
  | { kind: 'items'; items: PortItem[] }
  /** Items a command returned by port. A port it left out gets none. */
  | { kind: 'ports'; ports: Record<string, PortItem[]> }

/** What leaves a step through one of its output ports. */
export function itemsOnPort(output: StepOutput, portId: string, port: Port | undefined): PortItem[] {
  if (output.kind === 'ports') return output.ports[portId] ?? []
  if (output.kind === 'text') {
    // The port's declared type is the author saying what the step's text is,
    // for example `pr` for a command that prints a pull request's address.
    return [{ type: port == null || port.type === 'any' ? 'text' : port.type, value: output.text }]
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
  env: { SHOPFLOOR_INPUT_ITEMS_PATH: string; SHOPFLOOR_OUTPUT_ITEMS_PATH: string }
  /** The items the command returned, or undefined if it wrote no file. Throws if the file is wrong. */
  read(): Promise<Record<string, PortItem[]> | undefined>
  remove(): Promise<void>
}

export async function createItemFiles(node: GraphNode, inputs: StepInputs): Promise<ItemFiles> {
  const dir = await mkdtemp(join(tmpdir(), 'shopfloor-items-'))
  const inputPath = join(dir, 'input.json')
  const outputPath = join(dir, 'output.json')
  await writeFile(inputPath, JSON.stringify(inputs.ports))

  return {
    env: { SHOPFLOOR_INPUT_ITEMS_PATH: inputPath, SHOPFLOOR_OUTPUT_ITEMS_PATH: outputPath },
    async read() {
      let raw: string
      try {
        raw = await readFile(outputPath, 'utf8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw err
      }
      return parseReturnedItems(raw, node)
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
    // PowerShell 5 starts UTF-8 files with a byte order mark.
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
      return { type, value: entry['value'] }
    })
  }
  return ports
}

// ---------------------------------------------------------------------------
// Agents: items become part of the prompt.
// ---------------------------------------------------------------------------

// Codex and Cursor take the prompt as a command-line argument, and Windows
// limits a whole command line to 32,767 characters.
const MAX_PROMPT_CHARS = 24_000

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
  const half = Math.floor(limit / 2)
  return `${text.slice(0, half)}\n[${text.length - 2 * half} characters left out]\n${text.slice(-half)}`
}

/** What an agent step is shown of its input. `text` is empty when there is nothing to show. */
export function describeInputs(inputs: StepInputs): { text: string; images: RunContextImage[] } {
  const images: RunContextImage[] = []
  const parts: Array<{ port: string; type: string; body: string }> = []

  for (const [port, items] of Object.entries(inputs.ports)) {
    for (const { type, value } of items) {
      if (isImage(value)) {
        images.push({ name: value.name, mediaType: value.mediaType, base64Data: value.base64Data })
        continue
      }
      const body = typeof value === 'string' ? value : (JSON.stringify(value, null, 2) ?? '')
      // A NUL can't be passed on a command line.
      const clean = body.replaceAll('\0', '').trim()
      if (clean !== '') parts.push({ port, type, body: clean })
    }
  }
  if (parts.length === 0) return { text: '', images }

  // Short items leave their unused share to the long ones.
  const limits = new Map<object, number>()
  let left = MAX_PROMPT_CHARS
  const shortestFirst = [...parts].sort((a, b) => a.body.length - b.body.length)
  shortestFirst.forEach((part, i) => {
    const limit = Math.min(part.body.length, Math.floor(left / (shortestFirst.length - i)))
    limits.set(part, limit)
    left -= limit
  })

  const blocks = parts.map(
    (part) => `<item port="${part.port}" type="${part.type}">\n${shorten(part.body, limits.get(part) ?? 0)}\n</item>`
  )
  return { text: ['Input from earlier steps:', ...blocks].join('\n'), images }
}

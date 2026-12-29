import { createReadStream, existsSync, realpathSync, statSync } from 'fs'
import { mkdir, readFile, rm } from 'fs/promises'
import { createHash, randomUUID } from 'crypto'
import { dirname, join, sep } from 'path'
import { pipeline } from 'stream/promises'
import type { GraphNode, PortItem } from '../../shared/pipeline-types'
import { canBeText, isKnownItemType, itemFormat, itemProblem, linkedFiles, type KnownItemType } from '../../shared/item-types'

// ---------------------------------------------------------------------------
// Typed items from an agent (ADR-015). An agent can only talk, so it is asked to
// write its items to a file in its copy of the project, or to end its reply
// with them if it can't write files. Every AI tool can do one of the two.
// ---------------------------------------------------------------------------

/** How often an agent may correct its items before the step fails. */
export const MAX_CORRECTIONS = 2

/** The types a step's output ports ask for that the agent's reply alone can't be. */
export function agentItemTypes(node: GraphNode): KnownItemType[] {
  const types = node.outputPorts.map((p) => p.type)
  return [...new Set(types.filter((type): type is KnownItemType => isKnownItemType(type) && !canBeText(type)))]
}

/** A new name for every try, because steps can work side by side in one folder. Kept out of the run's branch. */
export async function newItemsFile(worktreePath: string): Promise<string> {
  const file = `.shopfloor-step-outputs/items-${randomUUID().slice(0, 8)}.json`
  await mkdir(dirname(join(worktreePath, file)), { recursive: true })
  return file
}

export function itemsInstruction(types: readonly KnownItemType[], node: GraphNode, file: string): string {
  const example = Object.fromEntries(types.map((type) => [type, []]))
  const single = types.filter((type) => node.outputPorts.some((p) => p.type === type && p.maxItems === 1))
  return [
    `The next step needs items from you, besides your reply. When your work is done, write them to the file ${file} as JSON: an object with a list for each type, like ${JSON.stringify(example)}.`,
    'If you can\'t write files, end your reply with the same JSON in a ```json block instead.',
    'Use an empty list for a type when there is nothing to report.',
    ...(single.length > 0 ? [`At most one of each: ${single.join(', ')}.`] : []),
    'Where an item links a file, give its path from the project folder, with / between folders. The file has to exist. Shopfloor fills in its size and sha256.',
    ...types.map((type) => `Format of a ${type} item, as JSON Schema: ${JSON.stringify(itemFormat(type))}`)
  ].join('\n')
}

/** The same question for a provider that can hold a model to a format, which a small model needs. */
export function itemsQuestion(types: readonly KnownItemType[]): { question: string; schema: Record<string, unknown> } {
  return {
    question: [
      `Now give the items that the next step needs from your work, as JSON with a list for each type: ${types.join(', ')}.`,
      'Copy names, words and numbers in full, exactly as you found them. Use an empty list for a type when there is nothing to report. For a linked file, give only its path from the project folder.'
    ].join('\n'),
    schema: {
      type: 'object',
      properties: Object.fromEntries(types.map((type) => [type, { type: 'array', items: shapeOnly(itemFormat(type)) }])),
      required: [...types]
    }
  }
}

/** What a model is held to while it writes. Patterns and limits are checked afterwards, since not every program can. */
function shapeOnly(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(shapeOnly)
  if (schema == null || typeof schema !== 'object') return schema
  const { pattern: _p, format: _f, minimum: _n, maximum: _x, exclusiveMinimum: _en, exclusiveMaximum: _ex, minLength: _l, maxLength: _m, properties, ...rest } = schema as Record<string, unknown>
  return {
    ...Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, shapeOnly(value)])),
    // Not a rule but a list of fields, and one of those may be called "format"
    ...(properties != null ? { properties: Object.fromEntries(Object.entries(properties).map(([field, value]) => [field, shapeOnly(value)])) } : {})
  }
}

export function correctionInstruction(problem: string, reply: string): string {
  return [
    'You already did this step. The files you changed are still there. Only the items you returned have to be corrected:',
    problem,
    'Keep your work as it is, and write the items again.',
    ...(reply.trim() !== '' ? [`Your earlier reply was:\n${reply.trim().slice(-4000)}`] : [])
  ].join('\n')
}

export type AgentItems = { items: PortItem[] } | { problem: string }

/** Reads and checks what the agent returned. The file is gone afterwards. */
export async function readAgentItems(worktreePath: string, file: string, reply: string, node: GraphNode): Promise<AgentItems> {
  const types = agentItemTypes(node)
  const path = join(worktreePath, file)
  const written = await readFile(path, 'utf8').catch(() => null)
  await rm(path, { force: true })
  const raw = written ?? lastJsonBlock(reply)
  if (raw == null) return { problem: `There is no file ${file}, and your reply has no JSON block with the items.` }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch (err) {
    return { problem: `The items are not valid JSON (${err instanceof Error ? err.message : String(err)}).` }
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return { problem: 'The items must be an object with a list for each type.' }

  const lists = parsed as Record<string, unknown>
  const problems: string[] = []
  const items: PortItem[] = []
  for (const type of Object.keys(lists)) {
    if (!(types as string[]).includes(type)) problems.push(`"${type}" is not one of the types to return: ${types.join(', ')}.`)
  }
  for (const type of types) {
    const list = lists[type]
    if (!Array.isArray(list)) {
      problems.push(`"${type}" must hold a list. Use an empty one when there is nothing to report.`)
      continue
    }
    const max = Math.max(...node.outputPorts.filter((p) => p.type === type).map((p) => p.maxItems ?? Infinity))
    if (list.length > max) problems.push(`"${type}" has ${list.length} items, but the step may return only ${max}.`)
    for (const [i, value] of (list as unknown[]).entries()) {
      const item = { type, value }
      const problem = missingFile(item, worktreePath) ?? itemProblem(await withFileFacts(item, worktreePath))
      if (problem != null) problems.push(`${type}, number ${i + 1}: ${problem}`)
      items.push(item)
    }
  }
  // All at once, so that one more try is enough to fix them
  return problems.length > 0 ? { problem: problems.slice(0, 10).join('\n') } : { items }
}

function lastJsonBlock(reply: string): string | null {
  return [...reply.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].at(-1)?.[1] ?? null
}

function missingFile(item: PortItem, worktreePath: string): string | null {
  const root = realpathSync(worktreePath) + sep
  for (const link of linkedFiles(item)) {
    if (link.in === 'data') return `"${link.path}" is not in the project. Agents can only return files from the project folder.`
    const path = join(worktreePath, link.path)
    if (!existsSync(path) || !statSync(path).isFile()) return `the file "${link.path}" does not exist.`
    // A link in the project could lead anywhere
    if (!realpathSync(path).startsWith(root)) return `the file "${link.path}" is not in the project.`
  }
  return null
}

/** Size and fingerprint come from the file itself: a model can only guess them. */
async function withFileFacts(item: PortItem, worktreePath: string): Promise<PortItem> {
  if (item.type === 'project-files') return item
  for (const link of linkedFiles(item)) {
    const path = join(worktreePath, link.path)
    const hash = createHash('sha256')
    await pipeline(createReadStream(path), hash)
    link.bytes = statSync(path).size
    link.sha256 = hash.digest('hex')
  }
  return item
}

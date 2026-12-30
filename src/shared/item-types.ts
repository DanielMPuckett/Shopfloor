import { z } from 'zod'
import { partSymbol } from './circuit/symbol'
import type { PortItem } from './pipeline-types'

// ---------------------------------------------------------------------------
// The items tools pass to each other (docs/tools/how-tools-work.md). Every type
// has a name, a version and a format that is checked wherever an item enters
// Shopfloor. A type that isn't listed here is the developer's own and can hold
// anything.
// ---------------------------------------------------------------------------

/** Data that is too large for an item, or that is a file by nature. */
const fileLink = z.object({
  /** In the project, or in Shopfloor's data folder for this project when `in` says so. Never outside them. */
  path: z.string().min(1).refine(staysInside, 'must be a path inside the project, with / between folders'),
  in: z.enum(['project', 'data']).optional(),
  bytes: z.number().int().nonnegative().optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'must be 64 hexadecimal digits').optional(),
  mediaType: z.string().optional()
})
export type FileLink = z.infer<typeof fileLink>

/** Also refuses Windows drives and shares, on every system: the item may be opened on another one. */
function staysInside(path: string): boolean {
  return !/^[/\\]|^[a-z]:|\\|\0/i.test(path) && !path.split('/').includes('..')
}

const name = z.string().trim().min(1)
/** With a time zone, so that events from two computers can be put in order. */
const time = z.iso.datetime({ offset: true })
const count = z.number().int().nonnegative()
const severity = z.enum(['info', 'low', 'medium', 'high', 'critical'])
export type Severity = z.infer<typeof severity>

/** Refuses an item that has none of the fields that could hold its content. */
function needs<T extends z.ZodObject>(schema: T, ...fields: Array<keyof z.infer<T> & string>): T {
  return schema.refine((value) => fields.some((field) => (value as Record<string, unknown>)[field] != null), {
    message: `needs ${fields.map((f) => `"${f}"`).join(' or ')}`
  })
}

/** The name of an entry in a tool's library, which is also the name of its file. */
export const entryId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/, 'must be small letters, digits and "-"')

/** What a pin does to its wire, which is what a wiring check goes by. */
export const PIN_KINDS = ['input', 'output', 'bidirectional', 'tri-state', 'passive', 'power-in', 'power-out', 'open-collector', 'open-emitter', 'not-connected', 'free', 'unspecified'] as const
const pinKind = z.enum(PIN_KINDS)

const pin = z.object({
  number: z.string().min(1),
  name: z.string(),
  kind: pinKind,
  /** What else it can be used as. A placed part says which one it uses. */
  roles: z.array(z.object({ name, kind: pinKind })).optional()
})

export type PartPin = z.infer<typeof pin>

const itemOrigin = z.object({
  /** The tool or step it came from, as people see it. */
  tool: name,
  /** The person, agent or run that made it. */
  madeBy: name,
  at: time,
  runId: z.string().optional(),
  step: z.string().optional()
})
export type AttachedFrom = z.infer<typeof itemOrigin>

const attachment = z.object({
  id: name,
  name,
  item: z.object({ type: name, version: z.number().int().positive().optional(), value: z.unknown() }).superRefine((item, ctx) => {
    const problem = itemProblem(item)
    if (problem != null) ctx.addIssue({ code: 'custom', message: problem })
  }),
  from: itemOrigin
})
export type TaskAttachment = z.infer<typeof attachment>

const task = z.object({
  /** Set when the task is on the Board. */
  id: z.string().optional(),
  title: name,
  description: z.string().optional(),
  status: z.string().optional(),
  /** What its own fields on the Board hold, by name, such as its type. */
  fields: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string())])).optional(),
  doneWhen: z.array(z.object({ text: name, done: z.boolean().optional() })).optional(),
  /** The titles of the unfinished tasks that it waits for. */
  blockedBy: z.array(z.string()).optional(),
  attachments: z.array(attachment).optional()
})
export type TaskItem = z.infer<typeof task>

const circuit = z.object({
  name,
  /** The drawing. Without it, the item is only a list of connections. */
  file: fileLink.optional(),
  parts: z.array(
    z.object({
      ref: name,
      value: z.string().optional(),
      footprint: z.string().optional(),
      /** Where it doesn't belong, such as a test signal that isn't on the board. */
      leaveOut: z.array(z.enum(['fitting', 'parts-list', 'board', 'simulation'])).optional(),
      /** The library entry it was placed from, and the version the drawing keeps. */
      part: z.object({ id: name, version: z.number().int().positive() }).optional()
    })
  ),
  nets: z.array(z.object({ name, pins: z.array(z.object({ ref: name, pin: z.string().min(1) })) }))
})
export type CircuitItem = z.infer<typeof circuit>

const capture = z.object({
  name,
  kind: z.enum(['network', 'web', 'bus', 'wireless']),
  file: fileLink,
  packets: count.optional(),
  startedAt: time.optional(),
  durationSeconds: z.number().nonnegative().optional()
})
export type CaptureItem = z.infer<typeof capture>

const finding = z.object({
  title: name,
  severity,
  /** Where it is, in whichever words fit: a file and line, an address or a part. */
  place: z.object({ file: z.string(), line: z.number().int().positive(), address: z.string(), part: z.string() }).partial().optional(),
  details: z.string().optional(),
  /** What shows that it is real. */
  proof: z.string().optional(),
  rule: z.string().optional()
})
export type FindingItem = z.infer<typeof finding>
export type EvidenceItem = { name: string; source: string; at: string; file: FileLink & { sha256: string }; note?: string }

const SCHEMAS = {
  text: z.string(),
  image: z.union([
    z.object({ name, mediaType: z.string().startsWith('image/'), base64Data: z.base64().min(1) }),
    z.object({ name, file: fileLink })
  ]),
  // A command that makes a pull request prints its address
  pr: z.union([
    z.string().min(1),
    z.number().int().positive(),
    needs(z.object({ url: z.url().optional(), number: z.number().int().positive().optional(), branch: name.optional(), title: z.string().optional() }), 'url', 'number', 'branch')
  ]),
  'project-files': z.object({
    files: z.array(z.object({ path: fileLink.shape.path, change: z.enum(['added', 'changed', 'deleted']).optional() })).min(1)
  }),
  document: needs(
    z.object({ name, format: z.enum(['markdown', 'html', 'text', 'pdf', 'office']), text: z.string().optional(), file: fileLink.optional() }),
    'text',
    'file'
  ),
  task,
  diagram: needs(
    z.object({
      name,
      kind: z.string().optional(),
      nodes: z.array(z.object({ id: name, label: z.string() })).optional(),
      edges: z.array(z.object({ from: name, to: name, label: z.string().optional() })).optional(),
      file: fileLink.optional()
    }),
    'nodes',
    'file'
  ),
  design: z.object({ name, kind: z.enum(['screen', 'component', 'prototype']), file: fileLink }),
  video: z.object({ name, file: fileLink, durationSeconds: z.number().nonnegative().optional() }),
  circuit,
  // Filled in at different times: a part can be drawn before it has a footprint
  part: z.object({
    id: entryId,
    version: z.number().int().positive(),
    name,
    value: z.string().optional(),
    /** The letters in front of its number in a drawing, such as U in U4. */
    prefix: z.string().regex(/^[A-Za-z]{1,4}$/, 'must be 1 to 4 letters').optional(),
    pins: z.array(pin),
    /**
     * Set on a supply symbol, such as Ground. It isn't a real part: its value names the wire on its power-in
     * pin, and all wires of that name are connected, on this sheet or on every sheet.
     */
    supply: z.enum(['everywhere', 'sheet']).optional(),
    /** How it is drawn. Without it, it is a box with its pins. */
    symbol: partSymbol.optional(),
    /** Anything else about it, such as the address of its data sheet. */
    fields: z.record(name, z.string()).optional(),
    footprint: z.unknown().optional(),
    model: z.unknown().optional()
  }),
  board: z.object({ name, file: fileLink, circuit: name.optional(), layers: z.number().int().positive().optional() }),
  'logic-design': z.object({ name, language: z.enum(['gates', 'verilog', 'vhdl']), files: z.array(fileLink).min(1), top: name.optional() }),
  firmware: z.object({ name, target: name, file: fileLink, version: z.string().optional() }),
  waveform: z
    .object({
      name,
      over: z.enum(['time', 'frequency']),
      signals: z.array(z.object({ name, unit: z.string().optional(), points: z.array(z.tuple([z.number(), z.number()])).optional() })).min(1),
      file: fileLink.optional()
    })
    .refine((value) => value.file != null || value.signals.every((s) => s.points != null), { message: 'needs "file", or "points" for every signal' }),
  capture,
  service: z.object({ name, address: name, health: z.enum(['up', 'down', 'unknown']).optional() }),
  host: z.object({ name, kind: z.enum(['computer', 'phone', 'board', 'network-device', 'container', 'other']), address: name.optional(), system: z.string().optional() }),
  log: needs(
    z.object({
      name,
      lines: z.array(z.object({ text: z.string(), at: time.optional(), level: z.enum(['debug', 'info', 'warning', 'error']).optional(), source: z.string().optional() })).optional(),
      file: fileLink.optional()
    }),
    'lines',
    'file'
  ),
  metric: needs(
    z.object({ name, unit: z.string().optional(), points: z.array(z.object({ at: time, value: z.number() })).optional(), file: fileLink.optional() }),
    'points',
    'file'
  ),
  alert: z.object({ title: name, severity, at: time, source: name.optional(), details: z.string().optional() }),
  'test-run': z.object({
    name,
    passed: count,
    failed: count,
    skipped: count.optional(),
    tests: z.array(z.object({ name, result: z.enum(['passed', 'failed', 'skipped']), message: z.string().optional() })).optional(),
    file: fileLink.optional()
  }),
  finding,
  evidence: z.object({ name, source: name, at: time, file: fileLink.extend({ sha256: fileLink.shape.sha256.unwrap() }), note: z.string().optional() }),
  case: z.object({
    name,
    kind: z.enum(['engagement', 'investigation']),
    rules: z.array(z.string()).optional(),
    startsAt: time.optional(),
    endsAt: time.optional()
  }),
  dataset: needs(
    z.object({
      name,
      columns: z.array(z.object({ name, type: z.enum(['text', 'number', 'boolean', 'time']).optional() })).min(1),
      rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))).optional(),
      rowCount: count.optional(),
      file: fileLink.optional()
    }),
    'rows',
    'file'
  ),
  model: z.object({ name, kind: z.enum(['ai', '3d']), file: fileLink, format: z.string().optional() }),
  package: needs(
    z.object({ name, version: name, kind: z.enum(['library', 'container-image', 'release']), files: z.array(fileLink).min(1).optional(), image: name.optional() }),
    'files',
    'image'
  ),
  'app-build': z.object({ name, platform: z.enum(['windows', 'macos', 'linux', 'android', 'ios', 'web']), file: fileLink, version: z.string().optional() }),
  binary: z.object({ name, file: fileLink, platform: z.string().optional() }),
  'infra-plan': z.object({
    name,
    changes: z.array(z.object({ action: z.enum(['create', 'change', 'replace', 'delete']), resource: name })),
    file: fileLink.optional()
  }),
  // Strict, so a value put here by mistake is refused instead of passed around
  'secret-ref': z.strictObject({ name, vault: name.optional() })
} satisfies Record<string, z.ZodType>

export type KnownItemType = keyof typeof SCHEMAS
export type ItemValue<T extends KnownItemType> = z.infer<(typeof SCHEMAS)[T]>

/** The version of each type's format. Raise it when old items no longer fit the new format. */
export const ITEM_VERSIONS = Object.fromEntries(Object.keys(SCHEMAS).map((type) => [type, 1])) as Record<KnownItemType, number>

export const KNOWN_ITEM_TYPES = Object.keys(SCHEMAS) as KnownItemType[]

/** What a person can fill in about a part. Its id, version and name belong to its library entry. */
export const partValue = SCHEMAS.part.omit({ id: true, version: true, name: true }).strict()
export type PartValue = z.infer<typeof partValue>

export function isKnownItemType(type: string): type is KnownItemType {
  return Object.hasOwn(SCHEMAS, type)
}

/** More than this belongs in a file: items are kept with queued runs, shown to agents and sent to the window. */
export const MAX_ITEM_BYTES = 1_000_000
/**
 * Plain text is what a command printed, and pictures come from the clipboard: neither has a file to link.
 * A task may carry many items, each with its own limit.
 */
const WITHOUT_LIMIT = new Set<string>(['text', 'image', 'task'])

/** What is wrong with an item, in words for a person or an agent. Null when it is right. */
export function itemProblem(item: PortItem): string | null {
  const { type, value, version } = item
  if (!isKnownItemType(type)) return null
  if (version != null && version > ITEM_VERSIONS[type]) {
    return `this ${type} item was made by a newer Shopfloor (format ${version}, and this one reads up to ${ITEM_VERSIONS[type]}).`
  }
  const checked = SCHEMAS[type].safeParse(value)
  if (!checked.success) return `a ${type} item has the wrong format: ${describeIssue(checked.error.issues[0], value)}.`
  if (!WITHOUT_LIMIT.has(type)) {
    const bytes = new TextEncoder().encode(JSON.stringify(value)).length
    if (bytes > MAX_ITEM_BYTES) {
      return `this ${type} item holds ${(bytes / 1e6).toFixed(1)} MB. Save the data as a file and link it instead.`
    }
  }
  return null
}

function describeIssue(issue: z.core.$ZodIssue, value: unknown): string {
  // Several formats fit. The one that got furthest says most about what was meant.
  if (issue.code === 'invalid_union') {
    const closest = issue.errors
      .flat()
      .sort((a, b) => b.path.length - a.path.length)
      .at(0)
    if (closest != null && closest.path.length > 0) return describeIssue(closest, value)
    return 'it holds something else'
  }
  const where = issue.path.map((key, i) => (typeof key === 'number' ? `[${key}]` : `${i > 0 ? '.' : ''}${String(key)}`)).join('')
  const subject = where === '' ? 'it' : `"${where}"`
  const found = issue.path.reduce<unknown>((at, key) => (at as Record<PropertyKey, unknown> | undefined)?.[key as string], value)
  if (found === undefined && issue.code !== 'custom') return `${subject} is missing`
  if (issue.code === 'invalid_type') return `${subject} must be ${issue.expected === 'string' ? 'text' : `a${/^[aeiou]/.test(issue.expected) ? 'n' : ''} ${issue.expected}`}`
  if (issue.code === 'invalid_value') return `${subject} must be one of: ${issue.values.join(', ')}`
  if (issue.code === 'unrecognized_keys') return `it can't hold ${issue.keys.map((k) => `"${k}"`).join(', ')}`
  if (issue.code === 'too_small') return `${subject} is ${issue.origin === 'string' || issue.origin === 'array' ? 'empty' : 'too small'}`
  if (issue.code === 'custom') return `${subject} ${issue.message}`
  return `${subject} is not valid (${issue.message})`
}

/** The files an item links, at any depth. They are the item's own objects, so a change to one changes the item. */
export function linkedFiles({ value }: PortItem): FileLink[] {
  const found: FileLink[] = []
  const look = (at: unknown): void => {
    if (at == null || typeof at !== 'object') return
    for (const [key, inside] of Object.entries(at)) {
      for (const entry of key === 'file' ? [inside] : key === 'files' && Array.isArray(inside) ? inside : []) {
        // A deleted file is named, not linked
        if (fileLink.safeParse(entry).success && (entry as { change?: unknown }).change !== 'deleted') found.push(entry as FileLink)
      }
      look(inside)
    }
  }
  look(value)
  return found
}

/** The format of a type as JSON Schema, for an agent that has to make one. */
export function itemFormat(type: KnownItemType): Record<string, unknown> {
  const { $schema: _, ...schema } = z.toJSONSchema(SCHEMAS[type], { unrepresentable: 'any', io: 'input' }) as Record<string, unknown>
  return schema
}

/** What to call an item: its own name, or else its type. */
export function itemName({ type, value }: PortItem): string {
  const { name, title } = (value != null && typeof value === 'object' ? value : {}) as { name?: unknown; title?: unknown }
  const own = [name, title].find((text) => typeof text === 'string' && text.trim() !== '')
  return typeof own === 'string' ? own : type
}

/** Whether plain text, such as what a command prints, can be an item of this type. */
export function canBeText(type: string): boolean {
  return !isKnownItemType(type) || SCHEMAS[type].safeParse('text').success
}

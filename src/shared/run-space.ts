import { z } from 'zod'
import type { PortItem } from './pipeline-types'

// ---------------------------------------------------------------------------
// What a command in an isolated run space may use. The project's pipeline file
// has it as `run_space`. Everything that isn't listed is blocked.
// ---------------------------------------------------------------------------

const folder = z.string().trim().min(1)

export const runSpaceLimits = z.strictObject({
  /** Folders and files it can read, from the project folder, or with ~ or / in front. */
  read: z.array(folder).default([]),
  /** Folders it can read and change. */
  write: z.array(folder).default(['.']),
  /** Addresses it can reach: `example.com`, `*.example.com` or `example.com:443`. */
  network: z
    .array(
      z
        .string()
        .trim()
        .regex(/^(\*\.)?([a-z\d]([a-z\d-]*[a-z\d])?\.)*[a-z\d]([a-z\d-]*[a-z\d])?(:\d{1,5})?$/i, 'Write an address such as example.com, *.example.com or example.com:443')
        .refine((address) => !/^\*\.[^.]+$/.test(address), 'This would open a whole top-level domain')
    )
    .default([]),
  memory_mb: z.number().int().min(16).default(2048),
  minutes: z.number().positive().max(24 * 60).default(10),
  /** What all snapshots of the project may take together. The oldest are deleted first. */
  snapshots_mb: z.number().int().min(1).default(5000)
})

export type RunSpaceLimits = z.infer<typeof runSpaceLimits>

/** Something the command tried that the limits don't allow. */
export interface BlockedAttempt {
  at: string
  kind: 'file' | 'network'
  /** The path or the address. */
  target: string
  detail: string
  /** The program that tried it, when the system tells. */
  program?: string
  /** How often. `at` is the first time. */
  times: number
}

export type StoppedBy = 'memory' | 'time' | 'person'

export interface RunSpaceResult {
  /** Null when it was stopped. */
  exitCode: number | null
  /** The limit that stopped it, or the person who did. */
  stoppedBy?: StoppedBy
  blocked: BlockedAttempt[]
  /** Attempts on other files and addresses, which were too many to list. */
  moreBlocked: number
  /** Which limits this system can't enforce or record fully. */
  gaps: string[]
  seconds: number
  /** The most memory that all its programs used together. */
  peakMemoryMb: number
}

/** The files a command can change, as they were at one moment. */
export interface SnapshotInfo {
  id: string
  name: string
  at: string
  /** The project, or the run's copy of it. */
  folder: string
  files: number
  bytes: number
}

/** What going back to a snapshot does, as full paths. */
export interface SnapshotChanges {
  /** Made since then. A folder stands for all that is in it. */
  deleted: string[]
  /** Changed or deleted since then. */
  restored: string[]
}

/** One run as it is kept in the project's data, without the parts that can be long. */
export interface RunSpaceSummary {
  id: string
  command: string
  startedAt: string
  passed: boolean
  exitCode: number | null
  stoppedBy?: StoppedBy
  /** How many attempts were blocked. */
  tried: number
}

/** What a person would add to the limits to allow a blocked attempt. */
export interface Allowance {
  list: 'read' | 'write' | 'network'
  entry: string
}

export interface RunSpaceRecord extends RunSpaceResult {
  id: string
  command: string
  limits: RunSpaceLimits
  startedAt: string
  passed: boolean
  /** The end of what it printed. */
  output: string
  /** Null for what stays blocked, whatever the limits say. */
  blocked: Array<BlockedAttempt & { allow: Allowance | null }>
  /** The record as a log and as evidence, to pass on. */
  items: PortItem[]
}

/** What the screen shows of a project. */
export interface RunSpaceState {
  limits: RunSpaceLimits
  /** Why this computer can't make a run space, with what to do about it. */
  problem: string | null
  /** Set when Shopfloor can solve that itself. */
  canSetUp: boolean
  running: { command: string; output: string } | null
  /** Why the last one could not run. */
  notRun: string | null
  runs: RunSpaceSummary[]
  snapshots: SnapshotInfo[]
}

export interface RunSpaceStart {
  command: string
  /** Undo all its changes to files when it does not pass. */
  reset: boolean
  /** What was sent to the tool. */
  items: PortItem[]
}

/** Told to the screen while a command runs. */
export type RunSpaceEvent = { type: 'output'; text: string } | { type: 'ended'; record: RunSpaceRecord } | { type: 'not-run'; problem: string }

/** Where the system can leave attempts out of its record. */
const NONE_SEEN = 'No attempts outside its limits were recorded'

/** In one or two sentences. */
export function howItEnded({ stoppedBy, exitCode, blocked, moreBlocked, gaps }: Pick<RunSpaceResult, 'stoppedBy' | 'exitCode' | 'blocked' | 'moreBlocked' | 'gaps'>, limits: RunSpaceLimits): string {
  const end = {
    memory: `Stopped, because it used more than ${limits.memory_mb} MB`,
    person: 'Stopped by a person',
    time: `Stopped after ${limits.minutes} ${limits.minutes === 1 ? 'minute' : 'minutes'}`
  }
  const tried = blocked.length + moreBlocked
  return `${stoppedBy != null ? end[stoppedBy] : `Ended with code ${exitCode ?? 'none'}`}. ${tried === 0 ? (gaps.length > 0 ? NONE_SEEN : 'It tried nothing outside its limits') : `Attempts blocked: ${tried}`}`
}

/** Names the variable with a command's own variables, as JSON. The run space passes no other on. */
export const COMMAND_ENV = 'SHOPFLOOR_RUN_SPACE_ENV'
/** Names the variable with the secrets among those, by the name to show instead of each, as JSON. */
export const COMMAND_SECRETS = 'SHOPFLOOR_RUN_SPACE_SECRETS'

/** Reads `run_space` from the pipeline file. Throws in words for the person when it is wrong. */
export function parseRunSpace(value: unknown): RunSpaceLimits {
  const parsed = runSpaceLimits.safeParse(value ?? {})
  if (parsed.success) return parsed.data
  const [issue] = parsed.error.issues
  throw new Error(`run_space in shopfloor.yaml${issue.path.length > 0 ? `, ${issue.path.join('.')}` : ''}: ${issue.message}`)
}

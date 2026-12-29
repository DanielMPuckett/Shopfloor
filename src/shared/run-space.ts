import { z } from 'zod'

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

export interface RunSpaceResult {
  /** Null when it was stopped. */
  exitCode: number | null
  /** The limit that stopped it. */
  stoppedBy?: 'memory' | 'time'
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

/** Reads `run_space` from the pipeline file. Throws in words for the person when it is wrong. */
export function parseRunSpace(value: unknown): RunSpaceLimits {
  const parsed = runSpaceLimits.safeParse(value ?? {})
  if (parsed.success) return parsed.data
  const [issue] = parsed.error.issues
  throw new Error(`run_space in shopfloor.yaml${issue.path.length > 0 ? `, ${issue.path.join('.')}` : ''}: ${issue.message}`)
}

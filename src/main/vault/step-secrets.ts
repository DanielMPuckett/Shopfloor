import { open, stat } from 'fs/promises'
import { join, sep } from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { readSecretRef, type RefFinding, secretProblems, secretsOf, SHORTEST_VALUE } from '../../shared/vault'
import type { PipelineStep, PortItem } from '../../shared/pipeline-types'
import { Mask } from './mask'
import type { SecretPermission, Vault } from './vault'

// ---------------------------------------------------------------------------
// Hands secrets of the vault to the one step that names them (ADR-023). They go
// to its command as variables. What it prints and returns is searched for them,
// and so are the files it changes, before anything else can read those.
// ---------------------------------------------------------------------------

const run = promisify(execFile)

export interface StepSecrets {
  env: Record<string, string>
  mask: Mask
  /** What to keep out of sight, by the name to show instead. */
  hidden: Record<string, string>
}

export interface AskPerson {
  /** Waits until the vault is open. Throws when the person won't open it. */
  unlock: (question: string) => Promise<void>
  /** Throws when the person refuses. */
  allow: (question: string) => Promise<void>
}

/** Null when the step names none. */
export async function secretsForStep(step: PipelineStep, by: SecretPermission, vault: Vault, ask: AskPerson): Promise<StepSecrets | null> {
  const problem = secretProblems(step)[0]
  if (problem != null) throw new Error(`"${step.name}": ${problem}.`)
  const named = Object.entries(secretsOf(step)).flatMap(([variable, ref]) => {
    const use = readSecretRef(ref)
    return use != null ? [{ ...use, variable }] : []
  })
  if (named.length === 0) return null

  const names = [...new Set(named.map(({ ref }) => ref))].join(', ')
  await opened(vault, ask, `"${step.name}" needs ${names} from the vault, which is locked. Unlock the vault to go on.`)
  const found = await vault.forStep(named, by)
  const short = found.find(({ hidden, value }) => hidden && value.trim().length < SHORTEST_VALUE)
  if (short != null) throw new Error(`"${short.ref}" is too short to be kept out of the log, so no step can use it. Use at least ${SHORTEST_VALUE} characters.`)

  const fresh = found.filter(({ allowed }) => !allowed)
  if (fresh.length > 0) {
    await ask.allow(
      [
        `"${step.name}" in the ${by.pipeline} pipeline wants to use ${[...new Set(fresh.map(({ ref }) => ref))].join(', ')} from the vault for the first time.`,
        `It gives the secret to this command: ${by.command}`,
        'The command, and every program of the project that it starts, can do anything with it. You are asked again when the command changes.'
      ].join('\n')
    )
    // It can have locked in the meantime
    await opened(vault, ask, `The vault locked again. Unlock it to go on with "${step.name}".`)
    await vault.allow(fresh, by)
  }
  const hidden = Object.fromEntries(found.flatMap(({ hidden: isHidden, ref, value }) => (isHidden ? [[ref, value]] : [])))
  return {
    hidden,
    env: Object.fromEntries(named.map(({ variable }, i) => [variable, found[i].value])),
    mask: new Mask(hidden)
  }
}

async function opened(vault: Vault, ask: AskPerson, question: string): Promise<void> {
  if (!vault.unlocked && !(await vault.state()).exists) throw new Error('There is no vault on this computer yet. Make one in the Password and secrets vault, and add the secret there.')
  while (!vault.unlocked) await ask.unlock(question)
}

const PIECE = 1024 * 1024

/** When a command started, and on which commit. */
export interface Moment {
  at: number
  commit: string
}

export const thisMoment = async (folder: string): Promise<Moment> => ({ at: Date.now(), commit: (await run('git', ['rev-parse', 'HEAD'], { cwd: folder })).stdout.trim() })

/**
 * Overwrites values that a command wrote to files, and returns those files. Only
 * looks at files that changed since it started, going by the time that a
 * program can't choose itself. `itemFiles` is the folder where it returned its
 * items, which is read without the secrets and then deleted.
 */
export async function removeFromFiles(folder: string, { at: since, commit }: Moment, mask: Mask, itemFiles: string): Promise<string[]> {
  // What it committed would be pushed with the run
  const { stdout: patches } = await run('git', ['log', '-p', '--no-ext-diff', '--no-textconv', `${commit}..HEAD`], { cwd: folder, maxBuffer: 1024 ** 3 })
  if (mask.namesIn(patches).length > 0) await run('git', ['reset', '-q', '--soft', commit], { cwd: folder })

  const values = [...mask.values.keys()].map((value) => Buffer.from(value)).sort((a, b) => b.length - a.length)
  const overlap = values[0]?.length ?? 0
  // Ignored files too, such as .env
  const { stdout } = await run('git', ['ls-files', '-z', '--cached', '--others'], { cwd: folder, maxBuffer: 1024 ** 3 })
  const changed: string[] = []
  for (const name of new Set(stdout.split('\0').filter(Boolean))) {
    const path = join(folder, name)
    if (path.startsWith(join(itemFiles, sep))) continue
    const info = await stat(path).catch(() => null)
    // Some systems keep the time in whole seconds
    if (info?.isFile() !== true || info.ctimeMs < since - 1000) continue
    if (await overwrite(path, values, overlap)) changed.push(name)
  }
  return changed
}

async function overwrite(path: string, values: Buffer[], overlap: number): Promise<boolean> {
  const file = await open(path, 'r')
  const places: Array<{ at: number; length: number }> = []
  try {
    const piece = Buffer.alloc(PIECE + overlap)
    for (let from = 0; ; from += PIECE) {
      const { bytesRead } = await file.read(piece, 0, piece.length, from)
      const bytes = piece.subarray(0, bytesRead)
      for (const value of values) for (let at = bytes.indexOf(value); at !== -1; at = bytes.indexOf(value, at + 1)) places.push({ at: from + at, length: value.length })
      if (bytesRead < piece.length) break
    }
  } finally {
    await file.close()
  }
  if (places.length === 0) return false
  // As long as before, so that a file of another kind stays whole
  const writing = await open(path, 'r+')
  try {
    for (const { at, length } of places) await writing.write(Buffer.alloc(length, '*'), 0, length, at)
    await writing.sync()
  } finally {
    await writing.close()
  }
  return true
}

/** What `check-refs` can't find out itself, because only the app opens the vault. */
export async function lookAtRefs({ steps, received, log, vault, ask }: { steps: PipelineStep[]; received: PortItem[]; log: string[]; vault: Vault; ask: AskPerson }): Promise<RefFinding[]> {
  const refs = [
    ...steps.flatMap((step) => Object.values(secretsOf(step)).map(String)),
    ...received.flatMap(({ type, value }) => (type === 'secret-ref' ? [(value as { name: string }).name] : []))
  ]
  if (refs.length === 0) return []
  await opened(vault, ask, 'The names of secrets are checked in the vault, which is locked. Unlock the vault to go on.')
  const findings: RefFinding[] = []
  for (const ref of new Set(refs)) {
    const use = readSecretRef(ref)
    try {
      if (use == null) throw new Error('This is not the name of a secret.')
      const [{ value, hidden }] = await vault.forStep([use], { project: '', pipeline: '', step: '', command: '' })
      const mask = new Mask(hidden ? { [ref]: value } : {})
      findings.push({ ref, problem: null, inLog: log.some((text) => mask.namesIn(text).length > 0) })
    } catch (err) {
      findings.push({ ref, problem: err instanceof Error ? err.message : String(err), inLog: false })
    }
  }
  return findings
}


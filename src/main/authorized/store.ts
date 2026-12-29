import { createHash } from 'crypto'
import { lookup } from 'dns/promises'
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'fs'
import { userInfo } from 'os'
import { dirname, join, sep } from 'path'
import { z } from 'zod'
import type { AuthorizedTarget, AuthorizedTargets, AuthorizedTargetsInput, AuthorizedTargetsState, RefusedAttempt } from '../../shared/authorized-targets'
import { isName, plainHost, plainTarget } from './scope'

// ---------------------------------------------------------------------------
// Where the lists are kept: in the person's own folder, never in a project, so
// that no agent, branch or pull request can bring one along (ADR-021).
// ---------------------------------------------------------------------------

/** Not `homedir()`: a script can set HOME, and would then choose the list. */
export const targetsFolder = (): string => join(userInfo().homedir, '.shopfloor', 'authorized-targets')

export type FindAddresses = (name: string) => Promise<string[]>

export const findAddresses: FindAddresses = async (name) => {
  const found = await lookup(name, { all: true, verbatim: true })
  return [...new Set(found.map(({ address }) => plainHost(address)).filter((a) => a != null))]
}

const entry = z.strictObject({ target: z.string(), addresses: z.array(z.string()).optional() })
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const savedList = z.strictObject({
  project: z.string(),
  permission: z.string().min(1),
  from: day,
  to: day,
  targets: z.array(entry).min(1),
  except: z.array(entry),
  rules: z.string(),
  savedAt: z.string()
})

export function projectTargetsFolder(projectPath: string, root = targetsFolder()): string {
  const real = realpathSync.native(projectPath)
  const path = process.platform === 'win32' ? real.toLowerCase() : real
  return join(root, createHash('sha256').update(path).digest('hex').slice(0, 24))
}

/** The project that `cwd` is in, also from a run's copy, which is inside it. */
export function projectOf(cwd: string): string {
  const real = realpathSync.native(cwd)
  const copies = real.indexOf(join(sep, '.shopfloor', 'worktrees', sep))
  if (copies !== -1) return real.slice(0, copies)
  for (let path = real; dirname(path) !== path; path = dirname(path)) if (existsSync(join(path, '.git'))) return path
  return real
}

/** The folder with the list for `cwd`: that of the nearest project around it that has one. */
export function findTargetsFolder(cwd: string, root = targetsFolder()): string | null {
  for (let path = realpathSync.native(cwd); ; path = dirname(path)) {
    const folder = projectTargetsFolder(path, root)
    if (existsSync(join(folder, 'list.json'))) return folder
    if (dirname(path) === path) return null
  }
}

/** Throws when the file is damaged, so that nothing is allowed by accident. */
export function readTargets(folder: string): AuthorizedTargets | null {
  const file = join(folder, 'list.json')
  if (!existsSync(file)) return null
  try {
    const { project: _, ...list } = savedList.parse(JSON.parse(readFileSync(file, 'utf8')))
    return list
  } catch {
    throw new Error(`The list of authorized targets in ${file} can't be read. Save it again in the project's settings.`)
  }
}

const MAX_SHOWN = 200

export function readState(projectPath: string, root = targetsFolder()): AuthorizedTargetsState {
  const folder = projectTargetsFolder(projectPath, root)
  const log = join(folder, 'refused.jsonl')
  const refused = !existsSync(log)
    ? []
    : readFileSync(log, 'utf8').split('\n').flatMap((line): RefusedAttempt[] => {
        try {
          return line === '' ? [] : [JSON.parse(line) as RefusedAttempt]
        } catch {
          // Cut off when the computer stopped. The others still count.
          return []
        }
      })
  return { list: readTargets(folder), refused: refused.slice(-MAX_SHOWN).reverse() }
}

export function recordRefused(folder: string, attempt: RefusedAttempt): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  appendFileSync(join(folder, 'refused.jsonl'), `${JSON.stringify(attempt)}\n`, { mode: 0o600 })
}

/** Saves what a person filled in. Names are looked up now, so the person sees where they lead. */
export async function saveTargets(projectPath: string, input: AuthorizedTargetsInput, root = targetsFolder(), find: FindAddresses = findAddresses): Promise<AuthorizedTargets> {
  const permission = input.permission.trim()
  if (permission === '') throw new Error('Say who gave permission.')
  if (![input.from, input.to].every((d) => day.safeParse(d).success)) throw new Error('Choose the first and the last day.')
  if (input.to < input.from) throw new Error('The last day is before the first day.')
  const [targets, except] = await Promise.all([withAddresses(input.targets, find, true), withAddresses(input.except, find, false)])
  if (targets.length === 0) throw new Error('Name at least one target.')

  const list: AuthorizedTargets = { permission, from: input.from, to: input.to, targets, except, rules: input.rules.trim(), savedAt: new Date().toISOString() }
  const folder = projectTargetsFolder(projectPath, root)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const file = join(folder, 'list.json')
  // A tool that reads at this moment gets the old list or the new one, never half of one
  writeFileSync(`${file}.new`, JSON.stringify({ project: projectPath, ...list }, null, 2), { mode: 0o600 })
  renameSync(`${file}.new`, file)
  return list
}

function withAddresses(texts: string[], find: FindAddresses, required: boolean): Promise<AuthorizedTarget[]> {
  const plain = texts.filter((t) => t.trim() !== '').map((text) => {
    const target = plainTarget(text)
    if (target == null) throw new Error(`"${text.trim()}" is not a name, an address or a range such as 192.0.2.0/24. Write one per line, without https:// or a port.`)
    return target
  })
  return Promise.all(
    [...new Set(plain)].map(async (target) => {
      if (!isName(target)) return { target }
      const addresses = await find(target).catch(() => [])
      // A name to leave alone is refused by its name, also when it leads nowhere now
      if (addresses.length === 0 && required) throw new Error(`${target} could not be found on the network, so tools could not be kept to it.`)
      return { target, addresses }
    })
  )
}

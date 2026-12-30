import { randomBytes } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { isDeepStrictEqual } from 'util'
import { isMap, parse, parseDocument, stringify } from 'yaml'
import { z } from 'zod'
import { entryId } from '../../shared/item-types'
import { entryProblem, keep, libraryKind, type EntryRef, type KeptEntry, type LibraryContents, type LibraryEntry, type LibraryPlace, type LibraryUse, type OwnPlace, type UsesFound } from '../../shared/library/kinds'
import { git } from '../git'

// ---------------------------------------------------------------------------
// The storage and rules of every tool's library (ADR-020). An entry is one
// readable file, in the project or in the user's own library. A design keeps a
// copy of every entry it uses, so a change here never changes a design.
// ---------------------------------------------------------------------------

export interface LibraryRoots {
  /** Left out where no project is open. */
  project?: string
  user: string
}

const FOLDER = 'shopfloor-library'

export const libraryRoots = (projectPath?: string): LibraryRoots => ({
  ...(projectPath != null ? { project: join(projectPath, FOLDER) } : {}),
  user: join(homedir(), '.shopfloor', 'library')
})

const entryFile = z.strictObject({
  kind: z.string(),
  name: z.string().trim().min(1),
  version: z.number().int().positive(),
  draft: z.strictObject({ madeBy: z.string().trim().min(1) }).optional(),
  value: z.unknown()
})

const reason = (err: unknown): string => (err instanceof Error ? err.message.split('\n')[0] : String(err))

/** The entry as a file to keep or to give to somebody. The same entry always gives the same text. */
export function entryText({ kind, name, version, draft, value }: Omit<LibraryEntry, 'id' | 'place'>): string {
  return stringify({ kind, name, version, ...(draft != null ? { draft } : {}), value }, { lineWidth: 0, aliasDuplicateObjects: false })
}

/** Reads an entry's file. Throws what is wrong with it. */
function readEntry(kindId: string, text: string): Omit<LibraryEntry, 'id' | 'place'> {
  const read = entryFile.safeParse(parse(text))
  if (!read.success) throw new Error(`"${read.error.issues[0].path.join('.') || 'file'}": ${read.error.issues[0].message}`)
  if (read.data.kind !== kindId) throw new Error(`This is a ${read.data.kind}, not a ${libraryKind(kindId).name}.`)
  const problem = entryProblem(kindId, read.data)
  if (problem != null) throw new Error(problem)
  return read.data
}

function folderOf(roots: LibraryRoots, place: LibraryPlace, kindId: string): string {
  const kind = libraryKind(kindId)
  if (place === 'built-in') throw new Error(`This ${kind.name} came with Shopfloor and can't be changed. Make a copy of it instead.`)
  const root = roots[place]
  if (root == null) throw new Error('Open a project first.')
  return join(root, kind.folder)
}

const fileOf = (roots: LibraryRoots, place: LibraryPlace, kindId: string, id: string): string =>
  join(folderOf(roots, place, kindId), `${entryId.parse(id)}.yaml`)

/** Everything of one kind, and the files that can't be read with the reason. */
export function listEntries(roots: LibraryRoots, kindId: string): LibraryContents {
  const entries: LibraryEntry[] = libraryKind(kindId).builtIn.map((entry) => ({ ...entry, kind: kindId, place: 'built-in' }))
  const problems: Array<{ file: string; problem: string }> = []
  for (const place of ['project', 'user'] as const) {
    if (roots[place] == null) continue
    const folder = folderOf(roots, place, kindId)
    if (!existsSync(folder)) continue
    for (const file of readdirSync(folder).filter((f) => f.endsWith('.yaml'))) {
      try {
        const id = file.slice(0, -'.yaml'.length)
        if (!entryId.safeParse(id).success) throw new Error('The name of the file can only have small letters, digits and "-".')
        entries.push({ ...readEntry(kindId, readFileSync(join(folder, file), 'utf8')), id, place })
      } catch (err) {
        problems.push({ file: join(folder, file), problem: reason(err) })
      }
    }
  }
  return { entries: entries.sort((a, b) => a.name.localeCompare(b.name)), problems }
}

export function getEntry(roots: LibraryRoots, place: LibraryPlace, kindId: string, id: string): LibraryEntry | null {
  const kind = libraryKind(kindId)
  if (place === 'built-in') {
    const entry = kind.builtIn.find((e) => e.id === id)
    return entry != null ? { ...entry, kind: kindId, place } : null
  }
  const file = fileOf(roots, place, kindId, id)
  return existsSync(file) ? { ...readEntry(kindId, readFileSync(file, 'utf8')), id, place } : null
}

/** A file that is half written could not be read any more. */
function replaceFile(path: string, text: string): void {
  writeFileSync(`${path}.new`, text)
  renameSync(`${path}.new`, path)
}

function write(roots: LibraryRoots, entry: LibraryEntry): LibraryEntry {
  const problem = entryProblem(entry.kind, entry)
  if (problem != null) throw new Error(problem)
  const file = fileOf(roots, entry.place, entry.kind, entry.id)
  mkdirSync(folderOf(roots, entry.place, entry.kind), { recursive: true })
  replaceFile(file, entryText(entry))
  return entry
}

/** Unlike any other, also in the library of somebody else who works on the project. */
function newId(name: string): string {
  const words = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '')
  return [words, randomBytes(3).toString('hex')].filter(Boolean).join('-')
}

/** Adds an entry: one that a person filled in, a copy, one from a file, or a draft by an agent. */
export function createEntry(roots: LibraryRoots, place: OwnPlace, entry: Pick<LibraryEntry, 'kind' | 'name' | 'value' | 'draft'>): LibraryEntry {
  const name = entry.name.trim()
  return write(roots, { kind: entry.kind, name, value: entry.value, id: newId(name), version: 1, place, ...(entry.draft != null ? { draft: entry.draft } : {}) })
}

export function copyEntry(roots: LibraryRoots, from: EntryRef, to: OwnPlace): LibraryEntry {
  const entry = getEntry(roots, from.place, from.kind, from.id)
  if (entry == null) throw new Error('This is no longer in the library.')
  const names = new Set(listEntries(roots, from.kind).entries.map((e) => e.name))
  let name = `${entry.name} copy`
  for (let n = 2; names.has(name); n++) name = `${entry.name} copy ${n}`
  return createEntry(roots, to, { ...entry, name })
}

/** Adds an entry from the text of a file that somebody exported. */
export function importEntry(roots: LibraryRoots, place: OwnPlace, kindId: string, text: string): LibraryEntry {
  return createEntry(roots, place, readEntry(kindId, text))
}

/** Saves a change as the next version. `version` is the one that was changed. */
export function changeEntry(roots: LibraryRoots, changed: LibraryEntry): LibraryEntry {
  // Refuses a built-in one before anything else
  folderOf(roots, changed.place, changed.kind)
  const current = getEntry(roots, changed.place, changed.kind, changed.id)
  if (current == null) throw new Error('This is no longer in the library.')
  if (current.version !== changed.version) {
    throw new Error(`"${current.name}" was changed to version ${current.version} in the meantime. Open it again before you change it.`)
  }
  const next = { ...changed, name: changed.name.trim() }
  if (next.name === current.name && isDeepStrictEqual(next.value, current.value)) return current
  return write(roots, { ...next, ...(current.draft != null ? { draft: current.draft } : {}), version: current.version + 1 })
}

/** A person looked at an agent's draft and wants to use it. `seen` is what they looked at. */
export function approveDraft(roots: LibraryRoots, seen: LibraryEntry): LibraryEntry {
  const current = getEntry(roots, seen.place, seen.kind, seen.id)
  if (current == null) throw new Error('This is no longer in the library.')
  if (!isDeepStrictEqual(current, seen)) throw new Error('This draft was changed in the meantime. Look at it again.')
  const { draft: _reviewed, ...entry } = current
  return write(roots, entry)
}

// ---------------------------------------------------------------------------
// Designs
// ---------------------------------------------------------------------------

const keptPath = (kindId: string, id: string): string[] => ['library', kindId, id]

/** The entries a design keeps. Every design file has them under `library`, by kind and id. */
export function keptEntries(designText: string): KeptEntry[] {
  const library = (parse(designText) as { library?: Record<string, Record<string, Omit<KeptEntry, 'kind' | 'id'>>> } | null)?.library ?? {}
  return Object.entries(library).flatMap(([kind, entries]) => Object.entries(entries ?? {}).map(([id, kept]) => ({ ...kept, kind, id })))
}

/** Which designs in these projects use an entry. */
export async function findUses(projectPaths: string[], entry: LibraryEntry): Promise<UsesFound> {
  const text = entryText({ ...entry, draft: undefined })
  const found: UsesFound = { text, uses: [], unread: [] }
  const patterns = libraryKind(entry.kind).usedIn.map((ending) => `*${ending}`)
  await Promise.all(
    projectPaths.map(async (project) => {
      let files: string[]
      try {
        files = (await git(project, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...patterns)).split('\0').filter(Boolean)
      } catch (err) {
        found.unread.push({ project, problem: reason(err) })
        return
      }
      for (const file of new Set(files)) {
        // Git also lists a file that was deleted and not committed yet
        if (!existsSync(join(project, file))) continue
        try {
          const kept = keptEntries(readFileSync(join(project, file), 'utf8')).find((k) => k.kind === entry.kind && k.id === entry.id)
          if (kept == null) continue
          const same = kept.name === entry.name && isDeepStrictEqual(kept.value, entry.value)
          found.uses.push({ project, file, version: kept.version, ...(same ? {} : { differs: entryText(kept) }) } satisfies LibraryUse)
        } catch (err) {
          found.unread.push({ project, file, problem: reason(err) })
        }
      }
    })
  )
  found.uses.sort((a, b) => a.project.localeCompare(b.project) || a.file.localeCompare(b.file))
  return found
}

/** Gives a design the entry as it is in the library now. The rest of the file stays as it is. */
export function updateDesign(designText: string, entry: LibraryEntry): string {
  const { kind, id, name, version, value } = keep(entry)
  const document = parseDocument(designText)
  if (document.errors.length > 0) throw new Error(reason(document.errors[0]))
  if (!isMap(document.contents) || !document.hasIn(keptPath(kind, id))) throw new Error(`This design doesn't use "${name}".`)
  document.setIn(keptPath(kind, id), document.createNode({ name, version, value }, { aliasDuplicateObjects: false }))
  return document.toString({ lineWidth: 0 })
}

/** Updates the designs a person chose, if they and the entry are still what that person saw. */
export async function updateDesigns(roots: LibraryRoots, ref: EntryRef, projectPaths: string[], seen: UsesFound['text'], chosen: LibraryUse[]): Promise<void> {
  const entry = getEntry(roots, ref.place, ref.kind, ref.id)
  const found = entry != null ? await findUses(projectPaths, entry) : null
  if (entry == null || found?.text !== seen || !chosen.every((use) => found.uses.some((now) => isDeepStrictEqual(now, use)))) {
    throw new Error('This was changed in the meantime. Look at the changes again.')
  }
  const texts = chosen.map(({ project, file }) => ({ path: join(project, file), text: updateDesign(readFileSync(join(project, file), 'utf8'), entry) }))
  for (const { path, text } of texts) replaceFile(path, text)
}

/** Refused with the places where the entry is used, until the person says to delete it anyway. */
export class EntryInUse extends Error {
  constructor(
    entry: LibraryEntry,
    readonly found: UsesFound
  ) {
    const places = [...found.uses.map((use) => join(use.project, use.file)), ...found.unread.map((u) => `${join(u.project, u.file ?? '')} (could not be read)`)]
    super(`"${entry.name}" is used in ${places.join(', ')}.`)
  }
}

/** Designs that use the entry keep their copy. `projectPaths` are the projects that could use it. */
export async function deleteEntry(
  roots: LibraryRoots,
  target: EntryRef,
  projectPaths: string[],
  evenIfUsed = false
): Promise<void> {
  const file = fileOf(roots, target.place, target.kind, target.id)
  const entry = getEntry(roots, target.place, target.kind, target.id)
  if (entry == null) return
  if (!evenIfUsed) {
    const found = await findUses(projectPaths, entry)
    if (found.uses.length > 0 || found.unread.length > 0) throw new EntryInUse(entry, found)
  }
  rmSync(file)
}

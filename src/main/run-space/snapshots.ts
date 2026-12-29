import { createHash, randomBytes } from 'crypto'
import { constants, createReadStream, type BigIntStats } from 'fs'
import { chmod, copyFile, lstat, mkdir, open, readdir, readFile, readlink, rename, rm, stat, symlink, unlink, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import type { RunSpaceLimits, SnapshotChanges, SnapshotInfo } from '../../shared/run-space'
import { copyOf, projectOf } from '../project-folder'
import { limitFolders, lockedPaths } from './limits'

// ---------------------------------------------------------------------------
// Snapshots of everything a command in a run space can change, ignored files
// and packages too. Each different file is kept once, so the next snapshot
// takes only what changed. A file counts as unchanged when the system says so:
// a program can set the time of a change back, but not the one that is read here.
// ---------------------------------------------------------------------------

/** Kept short, because there is one for every file. `s` says whether it changed since. */
type Entry = { t: 'd'; m: number } | { t: 'l'; to: string; dir?: true } | { t: 'f'; m: number; n: number; h: string; s: string }

interface Snapshot extends SnapshotInfo {
  folders: Record<string, Record<string, Entry>>
}

interface Place {
  cwd: string
  limits: RunSpaceLimits
}

const AT_ONCE = 32

const storeFolder = (cwd: string): string => join(projectOf(cwd), '.shopfloor', 'snapshots')
const objectPath = (store: string, hash: string): string => join(store, 'objects', hash.slice(0, 2), hash.slice(2))
const stamp = (s: BigIntStats): string => [s.size, s.ctimeNs, s.ino].join(' ')

export async function saveSnapshot({ cwd, limits }: Place, name: string): Promise<SnapshotInfo> {
  if (name.trim() === '') throw new Error('Give the snapshot a name.')
  return locked(cwd, async (store) => {
    const all = await readAll(store)
    if (all.some((s) => s.name === name && s.folder === copyOf(cwd))) throw new Error(`There is a snapshot named "${name}" already.`)
    const last = all.find((s) => s.folder === copyOf(cwd))

    const folders: Snapshot['folders'] = {}
    const skip = new Set(lockedPaths(cwd))
    for (const folder of writable(limits, cwd)) {
      const known = last?.folders[folder] ?? {}
      const entries: Record<string, Entry> = {}
      await eachOf(await listFiles(folder, skip), async ([path, s]) => {
        // Sockets and the like mean nothing without the program that made them
        if (s.isFile() || s.isDirectory() || s.isSymbolicLink()) entries[path] = await keep(store, join(folder, path), s, known[path])
      })
      folders[folder] = entries
    }

    const files = Object.values(folders).flatMap((entries) => Object.values(entries)).filter((e) => e.t === 'f')
    const info: SnapshotInfo = {
      id: `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
      name,
      at: new Date().toISOString(),
      folder: copyOf(cwd),
      files: files.length,
      bytes: files.reduce((sum, e) => sum + e.n, 0)
    }
    const allowed = limits.snapshots_mb * 1024 ** 2
    const own = sizeOf([{ ...info, folders }])
    if (own > allowed) {
      await removeUnused(store, all)
      throw new Error(`This snapshot takes ${Math.ceil(own / 1024 ** 2)} MB, and snapshots_mb in run_space allows ${limits.snapshots_mb} MB.`)
    }
    await writeWhole(join(store, `${info.id}.json`), JSON.stringify({ ...info, folders } satisfies Snapshot))

    // The oldest go first. Those of a copy that is gone can't be used any more.
    const left = [{ ...info, folders }]
    for (const old of all) if ((await exists(old.folder)) && sizeOf([...left, old]) <= allowed) left.push(old)
    await removeUnused(store, left)
    return info
  })
}

/** The snapshots of the project or the run's copy that `cwd` is in, newest first. */
export async function listSnapshots(cwd: string): Promise<SnapshotInfo[]> {
  const all = await readAll(storeFolder(cwd))
  return all.filter((s) => s.folder === copyOf(cwd)).map(({ folders: _, ...info }) => info)
}

export async function deleteSnapshot(cwd: string, name: string): Promise<void> {
  await locked(cwd, async (store) => {
    const all = await readAll(store)
    const gone = named(all, cwd, name)
    await removeUnused(store, all.filter((s) => s !== gone))
  })
}

/** What going back would do, without doing it. */
export async function compareSnapshot(place: Place, name: string): Promise<SnapshotChanges> {
  return locked(place.cwd, (store) => goBack(store, place, name, false))
}

/** Makes the files the same as in the snapshot again: every change since then is gone. */
export async function restoreSnapshot(place: Place, name: string): Promise<SnapshotChanges> {
  return locked(place.cwd, (store) => goBack(store, place, name, true))
}

async function goBack(store: string, { cwd }: Place, name: string, write: boolean): Promise<SnapshotChanges> {
  const { folders } = named(await readAll(store), cwd, name)
  const skip = new Set(lockedPaths(cwd))
  const changes: SnapshotChanges = { deleted: [], restored: [] }
  for (const [folder, entries] of Object.entries(folders)) {
    const now = new Map(await listFiles(folder, skip))
    // What is in a folder that goes is only named once, with that folder
    const extra = [...now.keys()].filter((path) => !Object.hasOwn(entries, path))
    const top = extra.filter((path) => Object.hasOwn(entries, dirname(path)) || dirname(path) === '.')
    changes.deleted.push(...top.map((path) => join(folder, path)))
    if (write) await eachOf(top, (path) => remove(join(folder, path)))

    const different: Array<[string, Entry]> = []
    await eachOf(Object.entries(entries), async ([path, entry]) => {
      if (!(await isSame(join(folder, path), now.get(path), entry))) different.push([path, entry])
    })
    changes.restored.push(...different.map(([path]) => join(folder, path)))
    if (!write) continue
    // A folder before what is in it: a link in its place could lead anywhere
    const isFolder = ([, entry]: [string, Entry]): boolean => entry.t === 'd'
    for (const [path, entry] of different.filter(isFolder).sort(([a], [b]) => a.length - b.length)) await putBack(store, join(folder, path), entry)
    await eachOf(different.filter((d) => !isFolder(d)), ([path, entry]) => putBack(store, join(folder, path), entry))
  }
  changes.deleted.sort()
  changes.restored.sort()
  return changes
}

async function isSame(path: string, now: BigIntStats | undefined, entry: Entry): Promise<boolean> {
  if (now == null) return false
  if (entry.t === 'l') return now.isSymbolicLink() && (await readlink(path)) === entry.to
  if (modeOf(now) !== entry.m) return false
  if (entry.t === 'd') return now.isDirectory()
  return now.isFile() && (stamp(now) === entry.s || (Number(now.size) === entry.n && (await hashOf(path)) === entry.h))
}

async function putBack(store: string, path: string, entry: Entry): Promise<void> {
  const now = await lstat(path).catch(() => null)
  if (entry.t === 'd') {
    if (now != null && !now.isDirectory()) await remove(path)
    if (now?.isDirectory() !== true) await mkdir(path)
    await chmod(path, entry.m)
    return
  }
  if (now?.isDirectory() === true) await remove(path)
  // Beside it and then in its place, so that other names of the same file keep what they have
  const beside = join(dirname(path), `.shopfloor-${randomBytes(6).toString('hex')}`)
  try {
    if (entry.t === 'l') {
      await symlink(entry.to, beside, process.platform !== 'win32' ? undefined : entry.dir === true ? 'junction' : 'file')
      await rm(path, { force: true })
    } else {
      await copyFile(objectPath(store, entry.h), beside, constants.COPYFILE_FICLONE)
      await chmod(beside, entry.m)
    }
    await rename(beside, path)
  } finally {
    await rm(beside, { force: true })
  }
}

/** Also what a program made read-only. */
async function remove(path: string): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true })
  } catch {
    for (const [inside, s] of await listFiles(path, new Set())) if (s.isDirectory()) await chmod(join(path, inside), 0o700)
    await rm(path, { recursive: true, force: true })
  }
}

async function keep(store: string, path: string, s: BigIntStats, known: Entry | undefined): Promise<Entry> {
  if (s.isSymbolicLink()) {
    const leadsToFolder = await stat(path).then((target) => target.isDirectory(), () => false)
    return { t: 'l', to: await readlink(path), ...(leadsToFolder ? { dir: true as const } : {}) }
  }
  if (s.isDirectory()) return { t: 'd', m: modeOf(s) }
  const [m, n] = [modeOf(s), Number(s.size)]
  if (known?.t === 'f' && known.s === stamp(s)) return { ...known, m }
  const h = await hashOf(path)
  const object = objectPath(store, h)
  if (!(await exists(object))) {
    await mkdir(dirname(object), { recursive: true })
    const beside = `${object}.${randomBytes(4).toString('hex')}`
    await copyFile(path, beside, constants.COPYFILE_FICLONE)
    await rename(beside, object)
  }
  return { t: 'f', m, n, h, s: stamp(s) }
}

const modeOf = (s: BigIntStats): number => (process.platform === 'win32' ? Number(s.mode) & 0o200 : Number(s.mode) & 0o777)

/** Everything in a folder with its path from there. Links are not followed. */
async function listFiles(folder: string, skip: Set<string>): Promise<Array<[string, BigIntStats]>> {
  const found: Array<[string, BigIntStats]> = []
  let level = ['']
  while (level.length > 0) {
    const next: string[] = []
    await eachOf(level, async (inside) => {
      const names = await readdir(join(folder, inside))
      await Promise.all(
        names.map(async (name) => {
          const path = join(inside, name)
          if (skip.has(join(folder, path))) return
          const s = await lstat(join(folder, path), { bigint: true })
          found.push([path, s])
          if (s.isDirectory()) next.push(path)
        })
      )
    })
    level = next
  }
  return found
}

/** The folders a command can change, without those inside another one. */
function writable(limits: RunSpaceLimits, cwd: string): string[] {
  const folders = [...new Set(limitFolders(limits, cwd).write)]
  return folders.filter((folder) => !folders.some((other) => other !== folder && folder.startsWith(join(other, '/'))))
}

async function readAll(store: string): Promise<Snapshot[]> {
  const names = await readdir(store).catch(() => [] as string[])
  const all = await Promise.all(names.filter((name) => name.endsWith('.json')).map(async (name) => JSON.parse(await readFile(join(store, name), 'utf8')) as Snapshot))
  return all.sort((a, b) => b.at.localeCompare(a.at))
}

function named(all: Snapshot[], cwd: string, name: string): Snapshot {
  const found = all.find((s) => s.folder === copyOf(cwd) && s.name === name)
  if (found == null) throw new Error(`There is no snapshot named "${name}".`)
  return found
}

/** What snapshots take together, with each different file once. */
function sizeOf(snapshots: Snapshot[]): number {
  const sizes = new Map<string, number>()
  for (const { folders } of snapshots) for (const entries of Object.values(folders)) for (const e of Object.values(entries)) if (e.t === 'f') sizes.set(e.h, e.n)
  return [...sizes.values()].reduce((sum, n) => sum + n, 0)
}

/** Deletes every snapshot but these, and the files that only the others had. */
async function removeUnused(store: string, left: Snapshot[]): Promise<void> {
  const ids = new Set(left.map((s) => `${s.id}.json`))
  for (const name of await readdir(store)) if (name.endsWith('.json') && !ids.has(name)) await unlink(join(store, name))
  const used = new Set(left.flatMap((s) => Object.values(s.folders).flatMap((entries) => Object.values(entries).flatMap((e) => (e.t === 'f' ? [e.h] : [])))))
  const objects = join(store, 'objects')
  await eachOf(await readdir(objects).catch(() => []), async (start) => {
    for (const rest of await readdir(join(objects, start))) if (!used.has(start + rest)) await rm(join(objects, start, rest), { force: true })
  })
}

/** One at a time, also between programs: one could delete a file that another counts on. */
async function locked<T>(cwd: string, work: (store: string) => Promise<T>): Promise<T> {
  const store = storeFolder(cwd)
  await mkdir(store, { recursive: true })
  const lock = join(store, 'lock')
  for (;;) {
    try {
      await writeFile(lock, String(process.pid), { flag: 'wx' })
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      const owner = Number(await readFile(lock, 'utf8').catch(() => ''))
      if (owner > 0 && !isRunning(owner)) await rm(lock, { force: true })
      else await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  try {
    return await work(store)
  } finally {
    await rm(lock, { force: true })
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function writeWhole(path: string, text: string): Promise<void> {
  const file = await open(`${path}.new`, 'w')
  try {
    await file.writeFile(text)
    await file.sync()
  } finally {
    await file.close()
  }
  await rename(`${path}.new`, path)
}

const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false)

async function hashOf(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const part of createReadStream(path)) hash.update(part as Buffer)
  return hash.digest('hex')
}

async function eachOf<T>(list: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, async () => {
    while (next < list.length) await work(list[next++])
  }))
}

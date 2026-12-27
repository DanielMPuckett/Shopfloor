// M4-05: general file operations for the in-app code editor, scoped to a
// worktree/checkout root path. Every entry point here takes `rootPath` (the
// scoped directory — a run's worktree, or the project's main checkout) plus
// a `relPath` that is resolved against it and verified to stay inside it, so
// a crafted `../../etc/passwd`-style relPath can never escape the scope the
// caller intended (see `resolveScoped`).
//
// Diff source (one of the design doc's flagged-open questions): resolved via
// `readFileAtHead`, which shells out to `git show HEAD:<path>` the same way
// `worktree/manager.ts` already shells out to git (`execFile('git', ['-C',
// rootPath, ...])`), rather than inventing a second git-access convention.
//
// Concurrent-edit conflict (another flagged-open question): resolved by
// watching open files with chokidar, the same library `yaml/ast-service.ts`
// already uses for `shopfloor.yaml`, and emitting a `files:changed` event
// whenever a watched file changes on disk from something other than this
// service's own `writeFile` call (tracked per-path via `ignoreNextChange`,
// mirroring `AstService`'s `_ignoreNextChange` flag). The renderer decides
// whether that's a silent refresh or a conflict banner, based on whether the
// open tab has unsaved local edits — this service doesn't need to know.
import { readFileSync, writeFileSync, mkdirSync, rmSync, renameSync, existsSync, statSync, readdirSync } from 'fs'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { dirname, join, relative, resolve, sep } from 'path'
import type { FSWatcher } from 'chokidar'
import type { FileTreeNode } from '../../shared/ipc-types'

const execFileAsync = promisify(execFile)

// Directories never shown in the tree and never watchable — matches what
// every other IDE-like file explorer hides, and keeps the tree from choking
// on a worktree's own `.git` internals or `node_modules`.
const IGNORED_DIR_NAMES = new Set(['.git', 'node_modules', '.shopfloor'])

// Files above this size (or containing a NUL byte in their first chunk)
// aren't read as text — the design doc explicitly didn't design a real
// binary/large-file experience beyond "a simple read-only notice", so this
// service only needs to report `binary: true`, not render anything.
const MAX_READABLE_BYTES = 2 * 1024 * 1024
const SNIFF_BYTES = 8000

export class ScopeViolationError extends Error {
  constructor(relPath: string) {
    super(`Path "${relPath}" escapes the scoped root`)
    this.name = 'ScopeViolationError'
  }
}

/**
 * Resolves `relPath` against `rootPath` and throws `ScopeViolationError` if
 * the result would land outside `rootPath` — the one choke point every
 * function below routes through, so no caller can independently forget the
 * check (`../../../etc/passwd`, an absolute path, a symlink-free `..` climb).
 */
export function resolveScoped(rootPath: string, relPath: string): string {
  const root = resolve(rootPath)
  const target = resolve(root, relPath)
  if (target !== root && !target.startsWith(root + sep)) {
    throw new ScopeViolationError(relPath)
  }
  return target
}

function toPosixRelative(root: string, absPath: string): string {
  return relative(root, absPath).split(sep).join('/')
}

// ---------------------------------------------------------------------------
// Tree listing
// ---------------------------------------------------------------------------

export function listTree(rootPath: string): FileTreeNode[] {
  const root = resolve(rootPath)

  function walk(dirAbs: string): FileTreeNode[] {
    let entries: string[]
    try {
      entries = readdirSync(dirAbs)
    } catch {
      return []
    }

    const nodes: FileTreeNode[] = []
    for (const name of entries.sort((a, b) => a.localeCompare(b))) {
      if (IGNORED_DIR_NAMES.has(name)) continue
      const abs = join(dirAbs, name)
      let isDir = false
      try {
        isDir = statSync(abs).isDirectory()
      } catch {
        continue
      }
      const path = toPosixRelative(root, abs)
      if (isDir) {
        nodes.push({ name, path, kind: 'folder', children: walk(abs) })
      } else {
        nodes.push({ name, path, kind: 'file' })
      }
    }
    // Folders before files, alphabetical within each — standard tree order.
    return nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
  }

  return walk(root)
}

// ---------------------------------------------------------------------------
// Read / write / create / delete / rename
// ---------------------------------------------------------------------------

export interface FileReadOutcome {
  content: string | null
  binary: boolean
}

export function readFile(rootPath: string, relPath: string): FileReadOutcome {
  const abs = resolveScoped(rootPath, relPath)
  let size = 0
  try {
    size = statSync(abs).size
  } catch (err) {
    throw new Error(`Cannot stat "${relPath}": ${err instanceof Error ? err.message : String(err)}`)
  }

  if (size > MAX_READABLE_BYTES) {
    return { content: null, binary: true }
  }

  const buf = readFileSync(abs)
  const sniffLength = Math.min(buf.length, SNIFF_BYTES)
  for (let i = 0; i < sniffLength; i++) {
    if (buf[i] === 0) {
      return { content: null, binary: true }
    }
  }

  return { content: buf.toString('utf8'), binary: false }
}

export function readFileAtHead(rootPath: string, relPath: string): Promise<string | null> {
  const root = resolve(rootPath)
  // Still validated through resolveScoped even though it's unused beyond the
  // check — a relPath that would escape the root must never reach `git show`
  // either (git would happily resolve `../` itself).
  resolveScoped(rootPath, relPath)
  const posixPath = relPath.split(sep).join('/')

  return execFileAsync('git', ['-C', root, 'show', `HEAD:${posixPath}`], { maxBuffer: MAX_READABLE_BYTES })
    .then(({ stdout }) => stdout)
    .catch(() => null) // Not tracked at HEAD (new/untracked file) — not a real error.
}

export function writeFile(rootPath: string, relPath: string, content: string): void {
  const abs = resolveScoped(rootPath, relPath)
  mkdirSync(dirname(abs), { recursive: true })
  // Every write goes through this one function, so marking the write as
  // self-inflicted lives here once rather than needing every caller (IPC
  // handler, future callers) to remember to call `markSelfWrite` itself.
  markSelfWrite(rootPath, relPath)
  writeFileSync(abs, content, 'utf8')
}

export function createFile(rootPath: string, relPath: string, kind: 'file' | 'folder'): void {
  const abs = resolveScoped(rootPath, relPath)
  if (existsSync(abs)) {
    throw new Error(`"${relPath}" already exists`)
  }
  if (kind === 'folder') {
    mkdirSync(abs, { recursive: true })
  } else {
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, '', 'utf8')
  }
}

export function deleteFile(rootPath: string, relPath: string): void {
  const abs = resolveScoped(rootPath, relPath)
  rmSync(abs, { recursive: true, force: true })
}

export function renameFile(rootPath: string, oldRelPath: string, newRelPath: string): void {
  const oldAbs = resolveScoped(rootPath, oldRelPath)
  const newAbs = resolveScoped(rootPath, newRelPath)
  if (existsSync(newAbs)) {
    throw new Error(`"${newRelPath}" already exists`)
  }
  mkdirSync(dirname(newAbs), { recursive: true })
  renameSync(oldAbs, newAbs)
}

// ---------------------------------------------------------------------------
// Per-file watch registry — refcounted so two open tabs on the same path
// (or a tab plus the tree's own dirty tracking) share one chokidar watcher.
// ---------------------------------------------------------------------------

export type FileChangeEmitter = (rootPath: string, relPath: string, content: string) => void

interface WatchEntry {
  watcher: FSWatcher
  refCount: number
  ignoreNextChange: boolean
}

const watches = new Map<string, WatchEntry>()

function watchKey(rootPath: string, relPath: string): string {
  return `${resolve(rootPath)}::${relPath}`
}

export function watchFile(rootPath: string, relPath: string, emit: FileChangeEmitter): void {
  const abs = resolveScoped(rootPath, relPath)
  const key = watchKey(rootPath, relPath)
  const existing = watches.get(key)
  if (existing != null) {
    existing.refCount++
    return
  }

  // chokidar v6 is ESM-only; this main-process module is CJS, so it must be
  // loaded via dynamic import rather than a static `require` — same
  // constraint `ast-service.ts` already documents for the same reason.
  void import('chokidar').then(({ watch }) => {
    // The watch may have been removed (unwatchFile called before the
    // dynamic import resolved) — don't resurrect it.
    const entry = watches.get(key)
    if (entry != null) return

    const watcher = watch(abs, { persistent: false, ignoreInitial: true })
    const newEntry: WatchEntry = { watcher, refCount: 1, ignoreNextChange: false }
    watches.set(key, newEntry)

    watcher.on('change', () => {
      const current = watches.get(key)
      if (current == null) return
      if (current.ignoreNextChange) {
        current.ignoreNextChange = false
        return
      }
      let content = ''
      try {
        content = readFileSync(abs, 'utf8')
      } catch {
        return
      }
      emit(rootPath, relPath, content)
    })
  })
}

export function unwatchFile(rootPath: string, relPath: string): void {
  const key = watchKey(rootPath, relPath)
  const entry = watches.get(key)
  if (entry == null) return
  entry.refCount--
  if (entry.refCount <= 0) {
    watches.delete(key)
    void entry.watcher.close()
  }
}

/** Marks the next disk change on this path as self-inflicted (this
 *  service's own write), so it isn't mistaken for an external edit and
 *  surfaced as a conflict. No-op if the path isn't currently watched. */
export function markSelfWrite(rootPath: string, relPath: string): void {
  const entry = watches.get(watchKey(rootPath, relPath))
  if (entry != null) entry.ignoreNextChange = true
}

/** Test-only: drop every watch without closing (used to reset state between
 *  test cases that don't go through the real chokidar import). */
export function __resetWatchesForTest(): void {
  watches.clear()
}

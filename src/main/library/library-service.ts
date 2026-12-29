import { existsSync } from 'fs'
import type Database from 'better-sqlite3'
import type { LibraryItemInProject } from '../../shared/ipc-types'

// ---------------------------------------------------------------------------
// Library storage (M2-02) — storage only. Two physically separate tables in
// two physically separate databases:
//
//   - `library_items` (global DB, `src/main/db/database.ts` GLOBAL_MIGRATIONS
//     v4): the shared library of skills/rules/prompts/personas/tools, stored
//     once at the app level.
//   - `library_item_copies` (per-project DB, PROJECT_MIGRATIONS v9): a
//     project's own editable copy of a global item, taken at a specific
//     version.
//
// Because the two tables live in different SQLite files there is no SQL
// foreign key between them — `copyLibraryItemIntoProject`/
// `publishLocalCopyBack` below take *both* database handles and do the
// cross-database bookkeeping in application code. Everything here is
// read/write helpers only; the IPC layer (M2-03) and import/editor UX
// (M2-04, M2-10) are separate tickets that call these.
//
// `is_dirty` is tracked explicitly (set on `updateLocalCopy`, cleared on
// copy and on `publishLocalCopyBack`) rather than derived by diffing
// `content` against the origin on every read — it's one extra column vs. a
// string comparison on every list/get call, and it stays correct even if a
// local edit happens to round-trip back to the original text.
// ---------------------------------------------------------------------------

export type LibraryItemKind = 'skill' | 'rule' | 'prompt' | 'persona' | 'tool'

export interface LibraryItem {
  id: string
  kind: LibraryItemKind
  name: string
  content: string
  version: number
  createdAt: number
  updatedAt: number
}

interface LibraryItemRow {
  id: string
  kind: LibraryItemKind
  name: string
  content: string
  version: number
  created_at: number
  updated_at: number
}

function rowToLibraryItem(row: LibraryItemRow): LibraryItem {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    content: row.content,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export interface LocalLibraryCopy {
  id: string
  originItemId: string
  originVersion: number
  kind: LibraryItemKind
  name: string
  content: string
  isDirty: boolean
  createdAt: number
  updatedAt: number
}

interface LocalLibraryCopyRow {
  id: string
  origin_item_id: string
  origin_version: number
  kind: LibraryItemKind
  name: string
  content: string
  is_dirty: number
  created_at: number
  updated_at: number
}

function rowToLocalCopy(row: LocalLibraryCopyRow): LocalLibraryCopy {
  return {
    id: row.id,
    originItemId: row.origin_item_id,
    originVersion: row.origin_version,
    kind: row.kind,
    name: row.name,
    content: row.content,
    isDirty: row.is_dirty === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

// ---------------------------------------------------------------------------
// Global library items
// ---------------------------------------------------------------------------

export interface CreateLibraryItemInput {
  kind: LibraryItemKind
  name: string
  content: string
}

/** Creates a new global library item at version 1. `(kind, name)` must be unique. */
export function createLibraryItem(globalDb: Database.Database, input: CreateLibraryItemInput): LibraryItem {
  const now = Date.now()
  const row: LibraryItemRow = {
    id: crypto.randomUUID(),
    kind: input.kind,
    name: input.name,
    content: input.content,
    version: 1,
    created_at: now,
    updated_at: now
  }

  globalDb
    .prepare(
      `INSERT INTO library_items (id, kind, name, content, version, created_at, updated_at)
       VALUES (@id, @kind, @name, @content, @version, @created_at, @updated_at)`
    )
    .run(row)

  return rowToLibraryItem(row)
}

/** A single global library item by id, or undefined if it doesn't exist. */
export function getLibraryItem(globalDb: Database.Database, id: string): LibraryItem | undefined {
  const row = globalDb.prepare(`SELECT * FROM library_items WHERE id = ?`).get(id) as
    | LibraryItemRow
    | undefined
  return row ? rowToLibraryItem(row) : undefined
}

/** All global library items, optionally filtered by kind, name ascending. */
export function listLibraryItems(globalDb: Database.Database, kind?: LibraryItemKind): LibraryItem[] {
  const rows = (
    kind
      ? globalDb.prepare(`SELECT * FROM library_items WHERE kind = ? ORDER BY name ASC`).all(kind)
      : globalDb.prepare(`SELECT * FROM library_items ORDER BY kind ASC, name ASC`).all()
  ) as LibraryItemRow[]
  return rows.map(rowToLibraryItem)
}

/**
 * Changes a library item, which makes a new version of it. Projects keep the
 * copy they have (ADR-012). `version` is the one that was changed.
 */
export function updateLibraryItem(globalDb: Database.Database, id: string, content: string, version: number): LibraryItem {
  const item = getLibraryItem(globalDb, id)
  if (!item) throw new Error('This item is no longer in the library.')
  if (item.version !== version) {
    throw new Error(`"${item.name}" was changed to version ${item.version} in the meantime. Open it again before you change it.`)
  }
  if (item.content === content) return item
  const next = { ...item, content, version: version + 1, updatedAt: Date.now() }
  globalDb
    .prepare(`UPDATE library_items SET content = ?, version = ?, updated_at = ? WHERE id = ?`)
    .run(next.content, next.version, next.updatedAt, id)
  return next
}

// ---------------------------------------------------------------------------
// Project-local copies
// ---------------------------------------------------------------------------

/**
 * Copies a global library item into a project's local DB at the item's
 * current version. Throws if the global item doesn't exist.
 */
export function copyLibraryItemIntoProject(
  globalDb: Database.Database,
  projectDb: Database.Database,
  itemId: string
): LocalLibraryCopy {
  const item = getLibraryItem(globalDb, itemId)
  if (!item) {
    throw new Error(`Library item not found: ${itemId}`)
  }

  const now = Date.now()
  const row: LocalLibraryCopyRow = {
    id: crypto.randomUUID(),
    origin_item_id: item.id,
    origin_version: item.version,
    kind: item.kind,
    name: item.name,
    content: item.content,
    is_dirty: 0,
    created_at: now,
    updated_at: now
  }

  projectDb
    .prepare(
      `INSERT INTO library_item_copies
         (id, origin_item_id, origin_version, kind, name, content, is_dirty, created_at, updated_at)
       VALUES (@id, @origin_item_id, @origin_version, @kind, @name, @content, @is_dirty, @created_at, @updated_at)`
    )
    .run(row)

  return rowToLocalCopy(row)
}

/** A single local copy by id, or undefined if it doesn't exist. */
export function getLocalCopy(projectDb: Database.Database, copyId: string): LocalLibraryCopy | undefined {
  const row = projectDb.prepare(`SELECT * FROM library_item_copies WHERE id = ?`).get(copyId) as
    | LocalLibraryCopyRow
    | undefined
  return row ? rowToLocalCopy(row) : undefined
}

/** All local copies in a project, optionally filtered by kind, name ascending. */
export function listLocalCopies(projectDb: Database.Database, kind?: LibraryItemKind): LocalLibraryCopy[] {
  const rows = (
    kind
      ? projectDb
          .prepare(`SELECT * FROM library_item_copies WHERE kind = ? ORDER BY name ASC`)
          .all(kind)
      : projectDb.prepare(`SELECT * FROM library_item_copies ORDER BY kind ASC, name ASC`).all()
  ) as LocalLibraryCopyRow[]
  return rows.map(rowToLocalCopy)
}

/** All local copies in a project taken from a given global item, across versions. */
export function listLocalCopiesForOrigin(
  projectDb: Database.Database,
  originItemId: string
): LocalLibraryCopy[] {
  const rows = projectDb
    .prepare(`SELECT * FROM library_item_copies WHERE origin_item_id = ? ORDER BY created_at ASC`)
    .all(originItemId) as LocalLibraryCopyRow[]
  return rows.map(rowToLocalCopy)
}

/**
 * Edits a local copy's content, marking it dirty. Throws if the copy
 * doesn't exist. Editor/import tickets (M2-04/M2-10) call this; it does not
 * touch the global item.
 */
export function updateLocalCopy(projectDb: Database.Database, copyId: string, content: string): LocalLibraryCopy {
  const existing = getLocalCopy(projectDb, copyId)
  if (!existing) {
    throw new Error(`Local library copy not found: ${copyId}`)
  }

  const updatedAt = Date.now()
  projectDb
    .prepare(`UPDATE library_item_copies SET content = ?, is_dirty = 1, updated_at = ? WHERE id = ?`)
    .run(content, updatedAt, copyId)

  return { ...existing, content, isDirty: true, updatedAt }
}

/**
 * Publishes a local copy's content back to its origin global item: bumps
 * the global item's version and content, then re-points the local copy at
 * the new version and clears its dirty flag. Throws if either the copy or
 * its origin item no longer exists.
 */
export function publishLocalCopyBack(
  globalDb: Database.Database,
  projectDb: Database.Database,
  copyId: string
): { item: LibraryItem; copy: LocalLibraryCopy } {
  const copy = getLocalCopy(projectDb, copyId)
  if (!copy) {
    throw new Error(`Local library copy not found: ${copyId}`)
  }

  const origin = getLibraryItem(globalDb, copy.originItemId)
  if (!origin) {
    throw new Error(`Origin library item not found: ${copy.originItemId}`)
  }

  // Optimistic-concurrency check (M2-10 design review): this copy was last
  // synced to `origin.version` at `copy.originVersion`. If the global item
  // has moved on since — another copy (or this same copy, from a stale
  // in-memory read) published first — blindly overwriting here would
  // silently clobber that other publish. Fail clearly instead so the caller
  // can re-sync and retry.
  if (copy.originVersion !== origin.version) {
    throw new Error(
      `Cannot publish: global item "${origin.name}" has moved to version ${origin.version} since this ` +
        `copy was last synced at version ${copy.originVersion}. Take the new version into the project first, on the item's page in the Library.`
    )
  }

  const now = Date.now()
  const nextVersion = origin.version + 1

  globalDb
    .prepare(`UPDATE library_items SET content = ?, version = ?, updated_at = ? WHERE id = ?`)
    .run(copy.content, nextVersion, now, origin.id)

  projectDb
    .prepare(`UPDATE library_item_copies SET origin_version = ?, is_dirty = 0, updated_at = ? WHERE id = ?`)
    .run(nextVersion, now, copyId)

  return {
    item: { ...origin, content: copy.content, version: nextVersion, updatedAt: now },
    copy: { ...copy, originVersion: nextVersion, isDirty: false, updatedAt: now }
  }
}

/** The copy of an item that a project's runs use. */
export function newestCopy(projectDb: Database.Database, itemId: string): LocalLibraryCopy | undefined {
  return listLocalCopiesForOrigin(projectDb, itemId).sort((a, b) => b.updatedAt - a.updatedAt).at(0)
}

/** Every project, with its copy of an item. One that can't be read says why and doesn't stop the others. */
export function listProjectsWithItem(
  projects: Array<{ id: string; name: string; path: string }>,
  itemId: string,
  getProjectDb: (projectPath: string) => Database.Database
): LibraryItemInProject[] {
  return projects.map(({ id, name, path }) => {
    const project = { projectId: id, projectName: name, projectPath: path }
    // Opening the database of a folder that is gone would make the folder again
    if (!existsSync(path)) return { ...project, copy: null, problem: 'The folder of this project is not there.' }
    try {
      return { ...project, copy: newestCopy(getProjectDb(path), itemId) ?? null }
    } catch (err) {
      return { ...project, copy: null, problem: err instanceof Error ? err.message : String(err) }
    }
  })
}

/**
 * Replaces a project's copy with what is in the library now. The person saw the
 * changes between `seen` and `version`, so anything else is refused.
 */
export function takeNewVersion(
  globalDb: Database.Database,
  projectDb: Database.Database,
  seen: LocalLibraryCopy,
  version: number
): LocalLibraryCopy {
  const copy = getLocalCopy(projectDb, seen.id)
  if (!copy) throw new Error('This project no longer has a copy.')
  const item = getLibraryItem(globalDb, copy.originItemId)
  if (!item) throw new Error('This item is no longer in the library.')
  if (item.version !== version || copy.content !== seen.content) {
    throw new Error('This was changed in the meantime. Look at the changes again.')
  }
  const updatedAt = Date.now()
  projectDb
    .prepare(`UPDATE library_item_copies SET content = ?, origin_version = ?, is_dirty = 0, updated_at = ? WHERE id = ?`)
    .run(item.content, item.version, updatedAt, copy.id)
  return { ...copy, content: item.content, originVersion: item.version, isDirty: false, updatedAt }
}

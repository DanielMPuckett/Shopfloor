import type Database from 'better-sqlite3'

interface ProjectRow {
  id: string
  name: string
  path: string
}

/**
 * Makes sure a project's own database (`.shopfloor/state.db`) knows the project
 * by the id it has in the app's list. Its tasks and runs refer to that id, so
 * without it none can be added.
 *
 * The two differ when the app's list was reset, when another copy of the app
 * opened the folder first, or when the file was deleted. What the project's
 * database holds under the old id moves to the new one.
 */
export function ensureProjectRow(projectDb: Database.Database, { id, name, path }: ProjectRow): void {
  const known = projectDb.prepare('SELECT path FROM projects WHERE id = ?').get(id) as { path: string } | undefined
  // Migration 22 made a row with only the id for a project whose board was used before it had a task.
  if (known != null && known.path !== id) return

  projectDb.transaction(() => {
    // The references are only checked once all of them have moved.
    projectDb.pragma('defer_foreign_keys = ON')
    projectDb.prepare('DELETE FROM projects WHERE id = ?').run(id)
    const old = projectDb.prepare('SELECT id FROM projects WHERE path = ?').get(path) as { id: string } | undefined
    if (old == null) {
      const now = Date.now()
      projectDb
        .prepare('INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, name, path, now, now)
      return
    }
    projectDb.prepare('UPDATE projects SET id = ? WHERE id = ?').run(id, old.id)
    const tables = projectDb
      .prepare(
        `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
         WHERE m.type = 'table' AND c.name = 'project_id'`
      )
      .all() as Array<{ name: string }>
    for (const table of tables) {
      // A table with one row per project may have one for the new id already.
      projectDb.prepare(`UPDATE OR IGNORE "${table.name}" SET project_id = ? WHERE project_id = ?`).run(id, old.id)
    }
  })()
}

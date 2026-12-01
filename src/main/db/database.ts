import Database from 'better-sqlite3'
import { mkdirSync } from 'fs'
import { dirname } from 'path'

// ---------------------------------------------------------------------------
// Schema migrations
// ---------------------------------------------------------------------------

const MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        path TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id),
        title TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id),
        status TEXT NOT NULL DEFAULT 'pending',
        branch_name TEXT,
        branch_url TEXT,
        started_at INTEGER,
        completed_at INTEGER,
        error TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS worktree_sessions (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id),
        project_id TEXT NOT NULL REFERENCES projects(id),
        path TEXT NOT NULL,
        branch TEXT NOT NULL,
        port_assignments TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'active',
        started_at INTEGER NOT NULL,
        completed_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS agent_messages (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id),
        step_name TEXT NOT NULL,
        role TEXT NOT NULL,
        type TEXT NOT NULL,
        content TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`
    ]
  }
]

function runMigrations(db: Database.Database): void {
  // Always ensure the migrations tracking table exists first
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`)

  const getMaxVersion = db.prepare('SELECT MAX(version) as version FROM schema_migrations')
  const row = getMaxVersion.get() as { version: number | null }
  const currentVersion = row.version ?? 0

  for (const migration of MIGRATIONS) {
    if (migration.version > currentVersion) {
      const applyMigration = db.transaction(() => {
        for (const stmt of migration.statements) {
          db.exec(stmt)
        }
        db
          .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
          .run(migration.version, Date.now())
      })
      applyMigration()
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Open (or create) a SQLite database, run pending migrations, and return it.
 *
 * @param dbPath  Path to the .db file, or `:memory:` for an in-process
 *                database (useful in tests).  For per-project databases the
 *                caller is responsible for passing `<projectDir>/.shopfloor/state.db`.
 */
export function getDatabase(dbPath: string): Database.Database {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true })
  }

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db)
  return db
}

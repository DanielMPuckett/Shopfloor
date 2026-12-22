import Database from 'better-sqlite3'
import { mkdirSync } from 'fs'
import { dirname } from 'path'

// ---------------------------------------------------------------------------
// Schema migrations — split by DB flavor
// ---------------------------------------------------------------------------

// Version 1 statements are identical in both flavors to avoid breaking existing
// open databases. The global DB historically got all tables (including tasks/runs
// it doesn't use); the per-project DB got all tables (including projects it
// doesn't use). That mismatch is not cleaned up here — only v2 diverges.
const V1_STATEMENTS = [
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

const PROJECT_MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: V1_STATEMENTS
  },
  {
    version: 2,
    statements: [
      // wave_steps: one row per pipeline step per run (power telemetry)
      `CREATE TABLE IF NOT EXISTS wave_steps (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        step_name TEXT NOT NULL,
        step_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        input_tokens INTEGER,
        output_tokens INTEGER,
        duration_ms INTEGER,
        started_at INTEGER,
        completed_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_wave_steps_run_id ON wave_steps(run_id)`,

      // quests: per-project production orders
      `CREATE TABLE IF NOT EXISTS quests (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        source TEXT,
        criteria TEXT,
        status TEXT NOT NULL DEFAULT 'backlog',
        xp_reward INTEGER NOT NULL DEFAULT 100,
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_quests_project_id ON quests(project_id)`,
      `CREATE INDEX IF NOT EXISTS idx_quests_status ON quests(status)`,

      // quest_runs: many-to-many join between quests and runs
      `CREATE TABLE IF NOT EXISTS quest_runs (
        quest_id TEXT NOT NULL REFERENCES quests(id) ON DELETE CASCADE,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        PRIMARY KEY (quest_id, run_id)
      )`,

      // recommendations: optimization suggestions per step
      `CREATE TABLE IF NOT EXISTS recommendations (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        step_name TEXT NOT NULL,
        suggestion_type TEXT NOT NULL,
        suggestion_json TEXT NOT NULL,
        seen INTEGER NOT NULL DEFAULT 0,
        dismissed_at INTEGER,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_recommendations_project ON recommendations(project_id, dismissed_at)`
    ]
  }
]

const GLOBAL_MIGRATIONS: Array<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: V1_STATEMENTS
  },
  {
    version: 2,
    statements: [
      // mastery_challenges: one per wave that produced code changes
      `CREATE TABLE IF NOT EXISTS mastery_challenges (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        project_id TEXT NOT NULL,
        challenge_type TEXT NOT NULL,
        title TEXT NOT NULL,
        context_snippet TEXT NOT NULL,
        skeleton_code TEXT NOT NULL,
        acceptance_test TEXT,
        xp_reward INTEGER NOT NULL DEFAULT 100,
        completed INTEGER NOT NULL DEFAULT 0,
        dismissed_at INTEGER,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mastery_challenges_run ON mastery_challenges(run_id)`,
      `CREATE INDEX IF NOT EXISTS idx_mastery_challenges_project ON mastery_challenges(project_id)`,

      // mastery_xp: one row per completed challenge
      `CREATE TABLE IF NOT EXISTS mastery_xp (
        id TEXT PRIMARY KEY,
        challenge_id TEXT NOT NULL REFERENCES mastery_challenges(id),
        project_id TEXT NOT NULL,
        xp_earned INTEGER NOT NULL,
        completed_at INTEGER NOT NULL
      )`
    ]
  }
]

// ---------------------------------------------------------------------------
// Migration runner
// ---------------------------------------------------------------------------

function runMigrations(
  db: Database.Database,
  migrations: Array<{ version: number; statements: string[] }>
): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )`)

  const getMaxVersion = db.prepare('SELECT MAX(version) as version FROM schema_migrations')
  const row = getMaxVersion.get() as { version: number | null }
  const currentVersion = row.version ?? 0

  for (const migration of migrations) {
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
 * @param dbPath   Path to the .db file, or `:memory:` for an in-process database
 *                 (useful in tests). For per-project databases the caller is
 *                 responsible for passing `<projectDir>/.shopfloor/state.db`.
 * @param flavor   Controls which migration set runs. `'global'` for the app-level
 *                 database at `userData/shopfloor.db`; `'project'` (default) for
 *                 per-project databases at `<projectPath>/.shopfloor/state.db`.
 */
export function getDatabase(
  dbPath: string,
  flavor: 'global' | 'project' = 'project'
): Database.Database {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true })
  }

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  runMigrations(db, flavor === 'global' ? GLOBAL_MIGRATIONS : PROJECT_MIGRATIONS)
  return db
}

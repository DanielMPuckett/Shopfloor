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
  },
  {
    version: 3,
    statements: [
      // grade_results: one row per (run, dimension) self-improvement-loop grading result
      `CREATE TABLE IF NOT EXISTS grade_results (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        dimension TEXT NOT NULL,
        grade TEXT NOT NULL,
        rationale TEXT NOT NULL,
        trigger_action TEXT,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_grade_results_run_id ON grade_results(run_id)`,
      `CREATE INDEX IF NOT EXISTS idx_grade_results_dimension ON grade_results(dimension)`,

      // task_images: metadata for images attached to a task at submission time.
      // Image bytes live on disk (decoded from the renderer's dataUrl); only the
      // path is stored here, never inline base64.
      `CREATE TABLE IF NOT EXISTS task_images (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        filename TEXT NOT NULL,
        file_path TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_task_images_task_id ON task_images(task_id)`
    ]
  },
  {
    version: 4,
    statements: [
      // Image-bearing MCP tool-call results (e.g. a Playwright MCP screenshot) need
      // somewhere to carry their images alongside the existing text-only `content`
      // column — stored as a JSON array of {name, filePath} (never inline base64,
      // see step-output-images.ts), nullable since almost all messages have none.
      `ALTER TABLE agent_messages ADD COLUMN images TEXT`
    ]
  },
  {
    version: 5,
    statements: [
      // improvement_state: one row per project, tracking the trigger orchestrator's
      // bookkeeping for automatic (non-manual) grading — how many runs have
      // completed since the last automatic grade (for every_n) and when the last
      // automatic grade happened (for backoff.min_interval_minutes).
      `CREATE TABLE IF NOT EXISTS improvement_state (
        project_id TEXT PRIMARY KEY,
        runs_since_grade INTEGER NOT NULL DEFAULT 0,
        last_auto_grade_at INTEGER
      )`,

      // notifications: pending notify_user trigger-action records, surfaced in the
      // UI with no other automatic side effect.
      `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        dimension TEXT NOT NULL,
        grade TEXT NOT NULL,
        suggested_action TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        dismissed_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_notifications_project ON notifications(project_id, dismissed_at)`
    ]
  },
  {
    version: 6,
    statements: [
      // A task created from "fetch issue -> create task" retains a reference
      // back to the source GitHub issue, so PR creation can close it automatically.
      `ALTER TABLE tasks ADD COLUMN source_issue_number INTEGER`,
      `ALTER TABLE tasks ADD COLUMN source_issue_url TEXT`
    ]
  },
  {
    version: 7,
    statements: [
      // bosses: Tech-Debt Boss Fights (#24). One row per deterministic finding
      // cluster (same file + rule) from the project's static analysis findings
      // (#18). No project_id column — like quests/wave_steps, this is a
      // per-project database, so the project is implicit.
      `CREATE TABLE IF NOT EXISTS bosses (
        id TEXT PRIMARY KEY,
        finding_key TEXT NOT NULL UNIQUE,
        file TEXT NOT NULL,
        rule TEXT NOT NULL,
        severity TEXT NOT NULL,
        sample_line INTEGER NOT NULL,
        finding_count INTEGER NOT NULL,
        max_hp INTEGER NOT NULL,
        current_hp INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        created_at INTEGER NOT NULL,
        defeated_at INTEGER
      )`,
      `CREATE INDEX IF NOT EXISTS idx_bosses_status ON bosses(status)`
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
  },
  {
    version: 3,
    statements: [
      // boss_xp: one row per defeated boss (#24), parallel to mastery_xp — no
      // FK to mastery_challenges since a boss isn't one; boss_id/project_id
      // are plain strings, same denormalized-reference convention mastery_xp
      // already uses for project_id.
      `CREATE TABLE IF NOT EXISTS boss_xp (
        id TEXT PRIMARY KEY,
        boss_id TEXT NOT NULL,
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

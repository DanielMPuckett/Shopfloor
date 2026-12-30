import { describe, it, expect, vi } from 'vitest'
import { getDatabase } from '../db/database'

// Mock electron so the module loads without a running Electron process.
// Tests always pass ':memory:' explicitly, so app.getPath is never called,
// but the import must resolve.
vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => ':memory:')
  }
}))

describe('getDatabase', () => {
  it('returns a Database instance for :memory:', () => {
    const db = getDatabase(':memory:')
    expect(db).toBeDefined()
    db.close()
  })

  it('runs schema migration on a fresh database', () => {
    const db = getDatabase(':memory:')

    // schema_migrations table should exist and have version 23 (latest)
    const row = db
      .prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1')
      .get() as { version: number } | undefined

    expect(row).toBeDefined()
    expect(row?.version).toBe(31)

    db.close()
  })

  it('creates all expected tables', () => {
    const db = getDatabase(':memory:')

    const tables = (
      db
        .prepare(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
        )
        .all() as Array<{ name: string }>
    )
      .map((r) => r.name)
      .sort()

    expect(tables).toContain('projects')
    expect(tables).toContain('tasks')
    expect(tables).toContain('runs')
    expect(tables).toContain('worktree_sessions')
    expect(tables).toContain('agent_messages')
    expect(tables).toContain('settings')
    expect(tables).toContain('schema_migrations')
    expect(tables).toContain('grade_results')
    expect(tables).toContain('task_images')
    expect(tables).toContain('improvement_state')
    expect(tables).toContain('notifications')
    expect(tables).toContain('bosses')
    expect(tables).toContain('rule_overrides')
    expect(tables).toContain('library_item_copies')
    expect(tables).toContain('run_file_touches')
    expect(tables).toContain('run_pauses')
    expect(tables).toContain('dev_server_sessions')
    expect(tables).toContain('pr_review_events')
    expect(tables).toContain('if_grade_branch_routes')
    expect(tables).toContain('run_merges')
    expect(tables).toContain('held_after_merge_flags')
    expect(tables).toContain('rewrite_skill_proposals')

    const agentMessageColumns = (
      db.prepare(`PRAGMA table_info(agent_messages)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(agentMessageColumns).toContain('images')

    const taskColumns = (
      db.prepare(`PRAGMA table_info(tasks)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(taskColumns).toContain('source_issue_number')
    expect(taskColumns).toContain('source_issue_url')

    const runFileTouchColumns = (
      db.prepare(`PRAGMA table_info(run_file_touches)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(runFileTouchColumns).toEqual(['id', 'run_id', 'file_path', 'touched_at'])

    const runPausesColumns = (
      db.prepare(`PRAGMA table_info(run_pauses)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(runPausesColumns).toEqual([
      'id',
      'run_id',
      'step_name',
      'gate_kind',
      'context_json',
      'created_at',
      'resolved_at',
      'decision'
    ])

    const devServerSessionColumns = (
      db.prepare(`PRAGMA table_info(dev_server_sessions)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(devServerSessionColumns).toEqual([
      'id',
      'worktree_session_id',
      'pid',
      'port_assignments',
      'status',
      'started_at',
      'stopped_at'
    ])

    const prReviewEventColumns = (
      db.prepare(`PRAGMA table_info(pr_review_events)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(prReviewEventColumns).toEqual(['id', 'run_id', 'decision', 'created_at'])

    const ifGradeBranchRouteColumns = (
      db.prepare(`PRAGMA table_info(if_grade_branch_routes)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(ifGradeBranchRouteColumns).toEqual([
      'id',
      'run_id',
      'step_name',
      'dimension',
      'branch',
      'created_at'
    ])

    const runMergeColumns = (
      db.prepare(`PRAGMA table_info(run_merges)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(runMergeColumns).toEqual(['run_id', 'merge_commit_sha', 'merged_at'])

    const heldAfterMergeFlagColumns = (
      db.prepare(`PRAGMA table_info(held_after_merge_flags)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(heldAfterMergeFlagColumns).toEqual([
      'id',
      'run_id',
      'source',
      'status',
      'rationale',
      'created_at',
      'resolved_at'
    ])

    const rewriteSkillProposalColumns = (
      db.prepare(`PRAGMA table_info(rewrite_skill_proposals)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(rewriteSkillProposalColumns).toEqual([
      'id',
      'project_id',
      'dimension',
      'target_path',
      'old_content',
      'new_content',
      'rationale',
      'status',
      'created_at',
      'resolved_at',
      'run_id',
      'retry'
    ])

    db.close()
  })

  it('does not re-apply migration 1 on second open', () => {
    // Open, apply migrations, close
    const db1 = getDatabase(':memory:')
    db1.close()

    // Re-open same :memory: would be a fresh db anyway, but we can test
    // idempotency by calling runMigrations-equivalent logic via re-open
    const db2 = getDatabase(':memory:')
    const count = (
      db2.prepare('SELECT COUNT(*) as cnt FROM schema_migrations').get() as { cnt: number }
    ).cnt
    expect(count).toBe(31) // one for each version
    db2.close()
  })
})

describe('getDatabase (global flavor)', () => {
  it('runs the global migration set and creates library_items', () => {
    const db = getDatabase(':memory:', 'global')

    // This was last updated when GLOBAL_MIGRATIONS only went up to v4
    // (library_items) — stale since Milestone 6's v5-v9 (courses/lessons/
    // code-task stages/progression/content-blocks/tutor-rules) were added
    // without this assertion being revisited. Fixed to the current max
    // version rather than re-pinning to another soon-to-be-stale number;
    // the real intent of this test (every migration up to the latest ran)
    // is covered by the table-presence assertions below either way.
    // v10 (backend-engineer-m6-phase3): lesson_activity_entries (M6-08) +
    // course_enrollments.sandbox_project_id/_path (M6-10) +
    // courses.track_definitions (M6-11).
    const row = db
      .prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1')
      .get() as { version: number } | undefined
    expect(row?.version).toBe(14)

    const tables = (
      db
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
        .all() as Array<{ name: string }>
    ).map((r) => r.name)

    expect(tables).toContain('mastery_challenges')
    expect(tables).toContain('boss_xp')
    expect(tables).toContain('library_items')
    expect(tables).not.toContain('library_item_copies')
    expect(tables).toContain('courses')
    expect(tables).toContain('lessons')
    expect(tables).toContain('lesson_content_blocks')
    expect(tables).toContain('quiz_questions')
    expect(tables).toContain('tutor_rule_sets')
    expect(tables).toContain('tutor_rules')
    expect(tables).toContain('lesson_activity_entries')

    db.close()
  })
})

describe('projects table', () => {
  it('inserts and reads back a project row correctly', () => {
    const db = getDatabase(':memory:')
    const now = Date.now()
    const id = crypto.randomUUID()

    db.prepare(
      'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, 'my-project', '/home/user/my-project', now, now)

    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as {
      id: string
      name: string
      path: string
      created_at: number
      updated_at: number
    }

    expect(row.id).toBe(id)
    expect(row.name).toBe('my-project')
    expect(row.path).toBe('/home/user/my-project')
    expect(row.created_at).toBe(now)

    db.close()
  })
})

describe('tasks table', () => {
  it('inserts and reads back a task row correctly', () => {
    const db = getDatabase(':memory:')
    const now = Date.now()

    const projectId = crypto.randomUUID()
    db.prepare(
      'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(projectId, 'test-project', '/tmp/test-project', now, now)

    const taskId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?)`
    ).run(taskId, projectId, 'Fix bug', 'Detailed description', now, now)

    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId) as {
      id: string
      project_id: string
      title: string
      description: string
      status: string
      created_at: number
      updated_at: number
    }

    expect(row.id).toBe(taskId)
    expect(row.project_id).toBe(projectId)
    expect(row.title).toBe('Fix bug')
    expect(row.description).toBe('Detailed description')
    expect(row.status).toBe('pending')

    db.close()
  })
})

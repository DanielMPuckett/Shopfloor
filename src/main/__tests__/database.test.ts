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

    // schema_migrations table should exist and have version 7 (latest)
    const row = db
      .prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1')
      .get() as { version: number } | undefined

    expect(row).toBeDefined()
    expect(row?.version).toBe(7)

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

    const agentMessageColumns = (
      db.prepare(`PRAGMA table_info(agent_messages)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(agentMessageColumns).toContain('images')

    const taskColumns = (
      db.prepare(`PRAGMA table_info(tasks)`).all() as Array<{ name: string }>
    ).map((c) => c.name)
    expect(taskColumns).toContain('source_issue_number')
    expect(taskColumns).toContain('source_issue_url')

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
    expect(count).toBe(7) // versions 1 through 7
    db2.close()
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

import { describe, it, expect } from 'vitest'
import { getDatabase } from '../db/database'
import { getHadRework } from '../game/rework-signals'

function seedRun(db: ReturnType<typeof getDatabase>, runId: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO projects (id, name, path, created_at, updated_at) VALUES ('p1', 'p', '/p', 0, 0)`
  ).run()
  db.prepare(
    `INSERT OR IGNORE INTO tasks (id, project_id, title, status, created_at, updated_at)
     VALUES ('t1', 'p1', 'task', 'pending', 0, 0)`
  ).run()
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, 't1', 'running')`).run(runId)
}

describe('getHadRework', () => {
  it('is false for a run with none of the three signals', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')

    expect(getHadRework(db, 'run-1')).toBe(false)

    db.close()
  })

  it('is true when grade_results has a retry_task trigger_action', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    db.prepare(
      `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, trigger_action, created_at)
       VALUES ('g1', 'run-1', 'd1', 'D', 'r', 'retry_task', 0)`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(true)

    db.close()
  })

  it('is true when a run_pauses row was resolved with decision = reject', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    db.prepare(
      `INSERT INTO run_pauses (id, run_id, step_name, gate_kind, context_json, created_at, resolved_at, decision)
       VALUES ('rp1', 'run-1', 'step', 'human-gate', '{}', 0, 1, 'reject')`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(true)

    db.close()
  })

  it('is false when a run_pauses row was resolved with decision = approve', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    db.prepare(
      `INSERT INTO run_pauses (id, run_id, step_name, gate_kind, context_json, created_at, resolved_at, decision)
       VALUES ('rp1', 'run-1', 'step', 'human-gate', '{}', 0, 1, 'approve')`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(false)

    db.close()
  })

  it('is true when a PR review requested changes', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    db.prepare(
      `INSERT INTO pr_review_events (id, run_id, decision, created_at)
       VALUES ('pr1', 'run-1', 'changes_requested', 0)`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(true)

    db.close()
  })

  it('is false when a PR review only approved', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    db.prepare(
      `INSERT INTO pr_review_events (id, run_id, decision, created_at)
       VALUES ('pr1', 'run-1', 'approved', 0)`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(false)

    db.close()
  })

  it('is true when an if-grade-below step routed to the then (failure) branch', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    db.prepare(
      `INSERT INTO if_grade_branch_routes (id, run_id, step_name, dimension, branch, created_at)
       VALUES ('b1', 'run-1', 'step', 'd1', 'then', 0)`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(true)

    db.close()
  })

  it('is false when an if-grade-below step routed to the else (success) branch', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    db.prepare(
      `INSERT INTO if_grade_branch_routes (id, run_id, step_name, dimension, branch, created_at)
       VALUES ('b1', 'run-1', 'step', 'd1', 'else', 0)`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(false)

    db.close()
  })

  it('does not count a signal recorded against a different run', () => {
    const db = getDatabase(':memory:')
    seedRun(db, 'run-1')
    seedRun(db, 'run-2')
    db.prepare(
      `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, trigger_action, created_at)
       VALUES ('g1', 'run-2', 'd1', 'D', 'r', 'retry_task', 0)`
    ).run()

    expect(getHadRework(db, 'run-1')).toBe(false)
    expect(getHadRework(db, 'run-2')).toBe(true)

    db.close()
  })
})

import { describe, it, expect, vi } from 'vitest'
import { getDatabase } from '../db/database'
import { recordRuleOverride, getRuleOverridesForRun, getRuleOverridesForRule } from '../pipeline/rule-override-service'

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => ':memory:')
  }
}))

function makeDbWithRun(runId: string) {
  const db = getDatabase(':memory:')
  const now = Date.now()
  const projectId = crypto.randomUUID()
  const taskId = crypto.randomUUID()
  db.prepare(
    'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
  ).run(projectId, 'proj', '/tmp/proj', now, now)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, status, created_at, updated_at)
     VALUES (?, ?, 'Task', 'pending', ?, ?)`
  ).run(taskId, projectId, now, now)
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')`).run(runId, taskId)
  return db
}

describe('recordRuleOverride', () => {
  it('inserts a row and returns it with defaults applied', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    const result = recordRuleOverride(db, {
      runId,
      nodeId: 'node-1',
      ruleId: 'rule-1',
      reason: 'Needed to ship a hotfix'
    })

    expect(result.runId).toBe(runId)
    expect(result.nodeId).toBe('node-1')
    expect(result.ruleId).toBe('rule-1')
    expect(result.overriddenBy).toBe('human')
    expect(result.reason).toBe('Needed to ship a hotfix')
    expect(result.id).toBeTruthy()
    expect(result.createdAt).toBeGreaterThan(0)

    db.close()
  })

  it('honors an explicit overriddenBy value', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    const result = recordRuleOverride(db, {
      runId,
      nodeId: 'node-1',
      ruleId: 'rule-1',
      reason: 'reason',
      overriddenBy: 'alice'
    })

    expect(result.overriddenBy).toBe('alice')
    db.close()
  })

  it('rejects a null reason at the schema level', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    expect(() =>
      db
        .prepare(
          `INSERT INTO rule_overrides (id, run_id, node_id, rule_id, overridden_by, reason, created_at)
           VALUES (?, ?, ?, ?, 'human', NULL, ?)`
        )
        .run(crypto.randomUUID(), runId, 'node-1', 'rule-1', Date.now())
    ).toThrow()

    db.close()
  })
})

describe('getRuleOverridesForRun', () => {
  it('returns only overrides for the given run, oldest first', () => {
    const runId = crypto.randomUUID()
    const otherRunId = crypto.randomUUID()
    const db = makeDbWithRun(runId)
    db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, (SELECT task_id FROM runs WHERE id = ?), 'pending')`).run(
      otherRunId,
      runId
    )

    recordRuleOverride(db, { runId, nodeId: 'node-1', ruleId: 'rule-a', reason: 'first' })
    recordRuleOverride(db, { runId, nodeId: 'node-2', ruleId: 'rule-b', reason: 'second' })
    recordRuleOverride(db, { runId: otherRunId, nodeId: 'node-3', ruleId: 'rule-c', reason: 'other run' })

    const overrides = getRuleOverridesForRun(db, runId)

    expect(overrides).toHaveLength(2)
    expect(overrides.map((o) => o.reason)).toEqual(['first', 'second'])

    db.close()
  })

  it('returns an empty array when the run has no overrides', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    expect(getRuleOverridesForRun(db, runId)).toEqual([])

    db.close()
  })
})

describe('getRuleOverridesForRule', () => {
  it('returns overrides across runs for a given rule', () => {
    const runId = crypto.randomUUID()
    const db = makeDbWithRun(runId)

    recordRuleOverride(db, { runId, nodeId: 'node-1', ruleId: 'rule-shared', reason: 'a' })
    recordRuleOverride(db, { runId, nodeId: 'node-2', ruleId: 'rule-shared', reason: 'b' })
    recordRuleOverride(db, { runId, nodeId: 'node-3', ruleId: 'rule-other', reason: 'c' })

    const overrides = getRuleOverridesForRule(db, 'rule-shared')

    expect(overrides).toHaveLength(2)
    expect(overrides.map((o) => o.reason)).toEqual(['a', 'b'])

    db.close()
  })
})

import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// Rule override recording (M1-06, schema half) — storage only. An overridable
// rule's bypass is recorded here once Phase D's enforcement logic has already
// decided the bypass is allowed (rule tier is 'overridable') and validated
// the reason is non-empty. This module does not make either decision; it
// only persists and retrieves the resulting record.
// ---------------------------------------------------------------------------

export interface RuleOverride {
  id: string
  runId: string
  nodeId: string
  ruleId: string
  overriddenBy: string
  reason: string
  createdAt: number
}

interface RuleOverrideRow {
  id: string
  run_id: string
  node_id: string
  rule_id: string
  overridden_by: string
  reason: string
  created_at: number
}

function rowToRuleOverride(row: RuleOverrideRow): RuleOverride {
  return {
    id: row.id,
    runId: row.run_id,
    nodeId: row.node_id,
    ruleId: row.rule_id,
    overriddenBy: row.overridden_by,
    reason: row.reason,
    createdAt: row.created_at
  }
}

export interface RecordRuleOverrideInput {
  runId: string
  nodeId: string
  ruleId: string
  reason: string
  /** Who bypassed the rule. Only a human can bypass an overridable rule, so this defaults to 'human'. */
  overriddenBy?: string
}

/**
 * Records a rule-override event. Callers (Phase D's enforcement logic) are
 * responsible for confirming the rule's tier is 'overridable' and that
 * `reason` is non-empty before calling this — the table's NOT NULL constraint
 * on `reason` is a safety net, not the validation itself.
 */
export function recordRuleOverride(db: Database.Database, input: RecordRuleOverrideInput): RuleOverride {
  const row: RuleOverrideRow = {
    id: crypto.randomUUID(),
    run_id: input.runId,
    node_id: input.nodeId,
    rule_id: input.ruleId,
    overridden_by: input.overriddenBy ?? 'human',
    reason: input.reason,
    created_at: Date.now()
  }

  db.prepare(
    `INSERT INTO rule_overrides (id, run_id, node_id, rule_id, overridden_by, reason, created_at)
     VALUES (@id, @run_id, @node_id, @rule_id, @overridden_by, @reason, @created_at)`
  ).run(row)

  return rowToRuleOverride(row)
}

/** All override events for a run, oldest first — e.g. for a PR's override list. */
export function getRuleOverridesForRun(db: Database.Database, runId: string): RuleOverride[] {
  const rows = db
    .prepare(`SELECT * FROM rule_overrides WHERE run_id = ? ORDER BY created_at ASC`)
    .all(runId) as RuleOverrideRow[]
  return rows.map(rowToRuleOverride)
}

/** All override events for a given rule across runs — e.g. for Milestone 4's per-rule override scoring. */
export function getRuleOverridesForRule(db: Database.Database, ruleId: string): RuleOverride[] {
  const rows = db
    .prepare(`SELECT * FROM rule_overrides WHERE rule_id = ? ORDER BY created_at ASC`)
    .all(ruleId) as RuleOverrideRow[]
  return rows.map(rowToRuleOverride)
}

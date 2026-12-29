import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import type Database from 'better-sqlite3'

// ---------------------------------------------------------------------------
// M5-10: the `rewrite_skill` approval-gate queue. `trigger-orchestrator.ts`'s
// `rewriteSkill()` no longer writes `.claude/skills/<dimension>/SKILL.md`
// directly — it calls `createRewriteSkillProposal` here instead, which only
// ever *stores* the proposed change. The actual file write happens only in
// `approveRewriteSkillProposal`, called from the `rewrite-skill-proposals:
// approve` IPC handler once the developer explicitly approves it in the UI.
// Rejecting (`rejectRewriteSkillProposal`) never touches the filesystem.
//
// Modeled on `held-after-merge.ts` — module-level CRUD + one canonical
// "do the real side effect" function, mirroring that file's structure for
// the same "pending, needs developer action" shape `notifications` (v5)
// established.
// ---------------------------------------------------------------------------

export interface RewriteSkillProposal {
  id: string
  projectId: string
  dimension: string
  targetPath: string
  oldContent: string | null
  newContent: string
  rationale: string
  status: 'pending' | 'approved' | 'rejected'
  runId: string | null
  retry: boolean
  createdAt: number
  resolvedAt: number | null
}

interface RewriteSkillProposalRow {
  id: string
  project_id: string
  dimension: string
  target_path: string
  old_content: string | null
  new_content: string
  rationale: string
  status: 'pending' | 'approved' | 'rejected'
  run_id: string | null
  retry: number
  created_at: number
  resolved_at: number | null
}

function rowToProposal(row: RewriteSkillProposalRow): RewriteSkillProposal {
  return {
    id: row.id,
    projectId: row.project_id,
    dimension: row.dimension,
    targetPath: row.target_path,
    oldContent: row.old_content,
    newContent: row.new_content,
    rationale: row.rationale,
    status: row.status,
    runId: row.run_id,
    retry: row.retry === 1,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at
  }
}

export interface CreateRewriteSkillProposalInput {
  projectId: string
  dimension: string
  targetPath: string
  newContent: string
  rationale: string
  runId?: string
  retry?: boolean
}

/**
 * Inserts a pending proposal. Callers (`trigger-orchestrator.ts`'s
 * `rewriteSkill`) are responsible for resolving `targetPath` and refusing to
 * call this at all when it resolves to a locked rule's target — this
 * function does not re-check that; it only persists the already-validated
 * proposal, same division of responsibility `recordRuleOverride` documents
 * for its own caller.
 *
 * Reads the current file content (if any) itself, so every caller gets the
 * same "old content, or null if this dimension has no skill file yet"
 * behavior without duplicating the read.
 */
export function createRewriteSkillProposal(
  db: Database.Database,
  input: CreateRewriteSkillProposalInput
): RewriteSkillProposal {
  const oldContent = existsSync(input.targetPath) ? readFileSync(input.targetPath, 'utf8') : null

  const row: RewriteSkillProposalRow = {
    id: crypto.randomUUID(),
    project_id: input.projectId,
    dimension: input.dimension,
    target_path: input.targetPath,
    old_content: oldContent,
    new_content: input.newContent,
    rationale: input.rationale,
    status: 'pending',
    run_id: input.runId ?? null,
    retry: input.retry === true ? 1 : 0,
    created_at: Date.now(),
    resolved_at: null
  }

  db.prepare(
    `INSERT INTO rewrite_skill_proposals
       (id, project_id, dimension, target_path, old_content, new_content, rationale, status, run_id, retry, created_at, resolved_at)
     VALUES (@id, @project_id, @dimension, @target_path, @old_content, @new_content, @rationale, @status, @run_id, @retry, @created_at, @resolved_at)`
  ).run(row)

  return rowToProposal(row)
}

/** All proposals for a project, most recent first. */
export function listRewriteSkillProposals(db: Database.Database, projectId: string): RewriteSkillProposal[] {
  const rows = db
    .prepare(`SELECT * FROM rewrite_skill_proposals WHERE project_id = ? ORDER BY created_at DESC`)
    .all(projectId) as RewriteSkillProposalRow[]
  return rows.map(rowToProposal)
}

/** Only `status = 'pending'` proposals — what the approval-gate UI lists front and center. */
export function getPendingRewriteSkillProposals(db: Database.Database, projectId: string): RewriteSkillProposal[] {
  const rows = db
    .prepare(`SELECT * FROM rewrite_skill_proposals WHERE project_id = ? AND status = 'pending' ORDER BY created_at ASC`)
    .all(projectId) as RewriteSkillProposalRow[]
  return rows.map(rowToProposal)
}

export class RewriteSkillProposalNotFoundError extends Error {
  constructor(id: string) {
    super(`No rewrite-skill proposal found with id "${id}"`)
    this.name = 'RewriteSkillProposalNotFoundError'
  }
}

export class RewriteSkillProposalAlreadyResolvedError extends Error {
  constructor(id: string, status: string) {
    super(`Rewrite-skill proposal "${id}" was already resolved (status: "${status}")`)
    this.name = 'RewriteSkillProposalAlreadyResolvedError'
  }
}

function getProposalOrThrow(db: Database.Database, id: string): RewriteSkillProposal {
  const row = db.prepare(`SELECT * FROM rewrite_skill_proposals WHERE id = ?`).get(id) as
    | RewriteSkillProposalRow
    | undefined
  if (row == null) throw new RewriteSkillProposalNotFoundError(id)
  return rowToProposal(row)
}

/**
 * Approve: writes `newContent` to `targetPath` (same `mkdirSync`/
 * `writeFileSync` the old direct-write code did, now gated behind this
 * explicit developer action) and marks the proposal resolved. Throws if the
 * proposal doesn't exist or was already resolved, rather than silently
 * double-writing or re-resolving.
 */
export function approveRewriteSkillProposal(db: Database.Database, id: string): RewriteSkillProposal {
  const proposal = getProposalOrThrow(db, id)
  if (proposal.status !== 'pending') {
    throw new RewriteSkillProposalAlreadyResolvedError(id, proposal.status)
  }

  mkdirSync(dirname(proposal.targetPath), { recursive: true })
  writeFileSync(proposal.targetPath, proposal.newContent, 'utf8')

  const resolvedAt = Date.now()
  db.prepare(`UPDATE rewrite_skill_proposals SET status = 'approved', resolved_at = ? WHERE id = ?`).run(
    resolvedAt,
    id
  )
  return { ...proposal, status: 'approved', resolvedAt }
}

/**
 * The run whose task is to be tried again now that `proposal` was answered.
 * That is after the last of its changes, and only when one was accepted.
 */
export function runToTryAgain(db: Database.Database, proposal: RewriteSkillProposal): string | null {
  if (!proposal.retry || proposal.runId == null) return null
  const statuses = db
    .prepare('SELECT DISTINCT status FROM rewrite_skill_proposals WHERE run_id = ? AND retry = 1')
    .pluck()
    .all(proposal.runId) as string[]
  return statuses.includes('approved') && !statuses.includes('pending') ? proposal.runId : null
}

/** Reject: marks the proposal resolved/rejected. Never touches the filesystem. */
export function rejectRewriteSkillProposal(db: Database.Database, id: string): RewriteSkillProposal {
  const proposal = getProposalOrThrow(db, id)
  if (proposal.status !== 'pending') {
    throw new RewriteSkillProposalAlreadyResolvedError(id, proposal.status)
  }

  const resolvedAt = Date.now()
  db.prepare(`UPDATE rewrite_skill_proposals SET status = 'rejected', resolved_at = ? WHERE id = ?`).run(
    resolvedAt,
    id
  )
  return { ...proposal, status: 'rejected', resolvedAt }
}

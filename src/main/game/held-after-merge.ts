import { execFile } from 'child_process'
import { promisify } from 'util'
import type Database from 'better-sqlite3'
import type { Boss } from './boss-fight-service'

const execFileAsync = promisify(execFile)

// ---------------------------------------------------------------------------
// M5-02 — merge-commit attribution + "held after merge" status.
//
// Schema (database-developer-phase0, migration v14):
//   run_merges            — one row per merged run, PK on run_id (a run
//                            merges at most once).
//   held_after_merge_flags — per-run flags, two independent paths:
//     source='manual'    status='active'                       (developer says so directly)
//     source='suggested' status='pending'|'confirmed'|'rejected' (git-blame derived, needs confirmation)
//   UNIQUE(run_id, source) — each path is single-valued per run, but both
//   paths may coexist on the same run.
//
// *** Metric-read invariant ***
// A rejected suggestion must NEVER count toward "held after merge" for any
// metric. `isHeldAfterMerge` below is the one function that encodes the
// correct filter (`status IN ('active', 'confirmed')` — never 'pending',
// never 'rejected'). Every future read path that needs to know whether a run
// is currently "held after merge" (M5-03's rework-signal rollup is the most
// likely next reader) should call this function rather than querying
// `held_after_merge_flags` directly, so the invariant can't be silently
// reintroduced by a hand-rolled query that forgets the status filter.
// ---------------------------------------------------------------------------

export interface RunMerge {
  runId: string
  mergeCommitSha: string
  mergedAt: number
}

export type HeldAfterMergeSource = 'manual' | 'suggested'
export type HeldAfterMergeStatus = 'active' | 'pending' | 'confirmed' | 'rejected'

export interface HeldAfterMergeFlag {
  id: string
  runId: string
  source: HeldAfterMergeSource
  status: HeldAfterMergeStatus
  rationale: string | null
  createdAt: number
  resolvedAt: number | null
}

interface RunMergeRow {
  run_id: string
  merge_commit_sha: string
  merged_at: number
}

interface HeldAfterMergeFlagRow {
  id: string
  run_id: string
  source: string
  status: string
  rationale: string | null
  created_at: number
  resolved_at: number | null
}

function rowToRunMerge(row: RunMergeRow): RunMerge {
  return { runId: row.run_id, mergeCommitSha: row.merge_commit_sha, mergedAt: row.merged_at }
}

function rowToFlag(row: HeldAfterMergeFlagRow): HeldAfterMergeFlag {
  return {
    id: row.id,
    runId: row.run_id,
    source: row.source as HeldAfterMergeSource,
    status: row.status as HeldAfterMergeStatus,
    rationale: row.rationale,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at
  }
}

// ---------------------------------------------------------------------------
// run_merges — written once at merge time (github:merge-pull-request handler).
// ---------------------------------------------------------------------------

/** Persists the real merge SHA against the run that produced the merged PR. */
export function recordRunMerge(
  db: Database.Database,
  runId: string,
  mergeCommitSha: string,
  mergedAt: number = Date.now()
): void {
  db.prepare(
    `INSERT INTO run_merges (run_id, merge_commit_sha, merged_at) VALUES (?, ?, ?)
     ON CONFLICT(run_id) DO UPDATE SET merge_commit_sha = excluded.merge_commit_sha, merged_at = excluded.merged_at`
  ).run(runId, mergeCommitSha, mergedAt)
}

export function getRunMerge(db: Database.Database, runId: string): RunMerge | null {
  const row = db.prepare(`SELECT * FROM run_merges WHERE run_id = ?`).get(runId) as RunMergeRow | undefined
  return row ? rowToRunMerge(row) : null
}

/** Reverse lookup: which run (if any) produced the merge commit `sha`. */
export function findRunIdForMergeCommit(db: Database.Database, sha: string): string | null {
  const row = db.prepare(`SELECT run_id FROM run_merges WHERE merge_commit_sha = ?`).get(sha) as
    | { run_id: string }
    | undefined
  return row?.run_id ?? null
}

/**
 * Resolves a run from a git branch name, using the same `runs.branch_name`
 * column `branch-output.ts` already writes (populated with the same
 * `shopfloor/run-<id prefix>` convention `worktree/manager.ts` uses to name
 * a run's branch) — so a merged PR's head branch can be mapped back to the
 * run that produced it without any new plumbing between the PR list and a
 * run id. Used by the `github:merge-pull-request` handler.
 */
export function getRunIdForBranch(db: Database.Database, branch: string): string | null {
  const row = db.prepare(`SELECT id FROM runs WHERE branch_name = ?`).get(branch) as { id: string } | undefined
  return row?.id ?? null
}

export function listMergedRuns(db: Database.Database): Array<RunMerge & { taskTitle: string }> {
  const rows = db
    .prepare(
      `SELECT rm.run_id, rm.merge_commit_sha, rm.merged_at, t.title as task_title
       FROM run_merges rm
       JOIN runs r ON r.id = rm.run_id
       JOIN tasks t ON t.id = r.task_id
       ORDER BY rm.merged_at DESC`
    )
    .all() as Array<RunMergeRow & { task_title: string }>
  return rows.map((row) => ({ ...rowToRunMerge(row), taskTitle: row.task_title }))
}

// ---------------------------------------------------------------------------
// held_after_merge_flags — manual path (immediate, no confirm step).
// ---------------------------------------------------------------------------

/** Manual "flag this merged PR as reverted/fixed later" action — takes effect immediately. */
export function flagHeldAfterMergeManually(
  db: Database.Database,
  runId: string,
  rationale: string | null = null
): HeldAfterMergeFlag {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO held_after_merge_flags (id, run_id, source, status, rationale, created_at)
     VALUES (?, ?, 'manual', 'active', ?, ?)
     ON CONFLICT(run_id, source) DO UPDATE SET rationale = excluded.rationale`
  ).run(id, runId, rationale, now)
  // Re-read rather than trust the just-generated id, since an ON CONFLICT
  // update keeps the original row's id.
  const flag = getHeldAfterMergeFlags(db, runId).find((f) => f.source === 'manual')
  if (flag == null) throw new Error(`Held-after-merge flag for run ${runId} was not saved`)
  return flag
}

// ---------------------------------------------------------------------------
// held_after_merge_flags — automatic/suggested path (git-blame derived,
// never auto-applied — pending until the developer explicitly confirms or
// rejects it).
// ---------------------------------------------------------------------------

/**
 * Creates a *suggested* (pending) held-after-merge flag for `runId`. Never
 * overwrites an existing suggested flag on this run — a run has at most one
 * suggested flag (schema's `UNIQUE(run_id, source)`), so if one already
 * exists (pending, confirmed, *or rejected*) this is a no-op: a rejected
 * suggestion must stay discarded, not get silently re-created by the next
 * finding that happens to blame the same run.
 */
export function suggestHeldAfterMergeFromBlame(
  db: Database.Database,
  runId: string,
  rationale: string
): HeldAfterMergeFlag | null {
  const id = crypto.randomUUID()
  const now = Date.now()
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO held_after_merge_flags (id, run_id, source, status, rationale, created_at)
       VALUES (?, ?, 'suggested', 'pending', ?, ?)`
    )
    .run(id, runId, rationale, now)
  if (result.changes === 0) return null
  return { id, runId, source: 'suggested', status: 'pending', rationale, createdAt: now, resolvedAt: null }
}

export function getHeldAfterMergeFlags(db: Database.Database, runId: string): HeldAfterMergeFlag[] {
  const rows = db
    .prepare(`SELECT * FROM held_after_merge_flags WHERE run_id = ? ORDER BY created_at`)
    .all(runId) as HeldAfterMergeFlagRow[]
  return rows.map(rowToFlag)
}

export interface PendingSuggestion extends HeldAfterMergeFlag {
  taskTitle: string
  mergeCommitSha: string
}

/** Every suggestion still awaiting developer confirm/reject, for the confirm/reject UI. */
export function getPendingSuggestions(db: Database.Database): PendingSuggestion[] {
  const rows = db
    .prepare(
      `SELECT f.*, t.title as task_title, rm.merge_commit_sha
       FROM held_after_merge_flags f
       JOIN runs r ON r.id = f.run_id
       JOIN tasks t ON t.id = r.task_id
       JOIN run_merges rm ON rm.run_id = f.run_id
       WHERE f.status = 'pending'
       ORDER BY f.created_at`
    )
    .all() as Array<HeldAfterMergeFlagRow & { task_title: string; merge_commit_sha: string }>
  return rows.map((row) => ({ ...rowToFlag(row), taskTitle: row.task_title, mergeCommitSha: row.merge_commit_sha }))
}

/** Developer confirms a suggested attribution — moves it to 'confirmed', now counted as held. */
export function confirmSuggestedFlag(db: Database.Database, id: string): void {
  db.prepare(`UPDATE held_after_merge_flags SET status = 'confirmed', resolved_at = ? WHERE id = ? AND status = 'pending'`).run(
    Date.now(),
    id
  )
}

/**
 * Developer rejects a suggested attribution — discarded, not applied. The
 * row is kept (status='rejected') as an audit trail, but per the metric-read
 * invariant documented at the top of this file, it must never again count as
 * "held" anywhere, and `suggestHeldAfterMergeFromBlame`'s INSERT OR IGNORE
 * guarantees it is never silently resurrected by a later finding either.
 */
export function rejectSuggestedFlag(db: Database.Database, id: string): void {
  db.prepare(`UPDATE held_after_merge_flags SET status = 'rejected', resolved_at = ? WHERE id = ? AND status = 'pending'`).run(
    Date.now(),
    id
  )
}

/**
 * The canonical "is this run currently held after merge" read — see the
 * metric-read invariant note at the top of this file. `status IN ('active',
 * 'confirmed')` only: 'pending' (not yet confirmed) and 'rejected'
 * (discarded) both correctly evaluate to not-held.
 */
export function isHeldAfterMerge(db: Database.Database, runId: string): boolean {
  const row = db
    .prepare(`SELECT 1 FROM held_after_merge_flags WHERE run_id = ? AND status IN ('active', 'confirmed') LIMIT 1`)
    .get(runId)
  return row != null
}

// ---------------------------------------------------------------------------
// Automatic path — git blame a flagged line back to its introducing commit,
// and check that commit against the run_id -> merge-sha mapping.
// ---------------------------------------------------------------------------

/**
 * Runs `git blame` on a single line and returns the commit SHA that
 * introduced it, or `null` if blame fails (uncommitted line, file not
 * tracked, not a git repo, etc. — never throws, since this is a best-effort
 * signal feeding a *suggestion*, not a required step).
 */
export async function findIntroducingCommitSha(projectPath: string, file: string, line: number): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', projectPath, 'blame', '-L', `${line},${line}`, '--porcelain', '--', file],
      { maxBuffer: 1024 * 1024 }
    )
    // --porcelain's first line is: "<40-hex-sha> <origline> <finalline> [<numlines>]"
    const sha = stdout.split('\n', 1)[0]?.split(' ', 1)[0]
    if (sha == null || !/^[0-9a-f]{40}$/i.test(sha)) return null
    // All-zero sha = an uncommitted/working-tree line — no real commit to attribute.
    if (/^0+$/.test(sha)) return null
    return sha
  } catch {
    return null
  }
}

export interface BlameableFinding {
  file: string
  line: number
  findingKey: string
  rule: string
}

/**
 * For each newly-spawned finding, blames the flagged line back to its
 * introducing commit and checks that commit against `run_merges`. A match
 * creates a *suggested* (pending) attribution — never applied automatically
 * (AC #3) — for the developer to confirm or reject.
 *
 * Intended call site: right after `syncBossesForProject` (boss-fight-service.ts),
 * passed that call's `spawned` bosses. NOTE as of M5-02: nothing in
 * production calls `syncBossesForProject` yet either (confirmed by grep —
 * only `boss-fight-service.test.ts` calls it; `runStaticAnalysis` isn't
 * wired into the pipeline runner). This function is ready for whichever
 * ticket wires real static-analysis runs into the pipeline to call,
 * immediately after `syncBossesForProject`.
 */
export async function recordMergeAttributionSuggestions(
  db: Database.Database,
  projectPath: string,
  findings: BlameableFinding[]
): Promise<PendingSuggestion[]> {
  const created: HeldAfterMergeFlag[] = []
  for (const finding of findings) {
    const sha = await findIntroducingCommitSha(projectPath, finding.file, finding.line)
    if (sha == null) continue
    const runId = findRunIdForMergeCommit(db, sha)
    if (runId == null) continue
    const rationale = `${finding.rule} finding at ${finding.file}:${finding.line} (commit ${sha.slice(0, 8)})`
    const flag = suggestHeldAfterMergeFromBlame(db, runId, rationale)
    if (flag != null) created.push(flag)
  }
  if (created.length === 0) return []
  // Re-read with task/merge context for the caller (matches getPendingSuggestions' shape).
  const pending = getPendingSuggestions(db)
  const createdIds = new Set(created.map((f) => f.id))
  return pending.filter((f) => createdIds.has(f.id))
}

// Re-exported purely so callers that already import `Boss` from
// boss-fight-service can pass its `spawned` array straight into
// `recordMergeAttributionSuggestions` via this narrower shape.
export function bossToBlameableFinding(boss: Boss): BlameableFinding {
  return { file: boss.file, line: boss.sampleLine, findingKey: boss.findingKey, rule: boss.rule }
}

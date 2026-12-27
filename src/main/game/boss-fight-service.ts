import type Database from 'better-sqlite3'
import type { StaticAnalysisFinding } from './tech-debt/static-analysis'

// ---------------------------------------------------------------------------
// Tech-Debt Boss Fights (#24) — maps normalized static-analysis findings
// (#18) into "boss" records the Quest Board-adjacent UI (#25) can render,
// with HP derived from severity/count and defeat-detection by diffing each
// run's findings against the previous set.
// ---------------------------------------------------------------------------

export type BossStatus = 'active' | 'defeated'

export interface Boss {
  id: string
  findingKey: string
  file: string
  rule: string
  severity: 'error' | 'warning'
  sampleLine: number
  findingCount: number
  maxHp: number
  currentHp: number
  status: BossStatus
  createdAt: number
  defeatedAt: number | null
}

interface BossRow {
  id: string
  finding_key: string
  file: string
  rule: string
  severity: string
  sample_line: number
  finding_count: number
  max_hp: number
  current_hp: number
  status: string
  created_at: number
  defeated_at: number | null
}

function rowToBoss(row: BossRow): Boss {
  return {
    id: row.id,
    findingKey: row.finding_key,
    file: row.file,
    rule: row.rule,
    severity: row.severity as Boss['severity'],
    sampleLine: row.sample_line,
    findingCount: row.finding_count,
    maxHp: row.max_hp,
    currentHp: row.current_hp,
    status: row.status as BossStatus,
    createdAt: row.created_at,
    defeatedAt: row.defeated_at
  }
}

// ---------------------------------------------------------------------------
// Finding -> boss clustering (deterministic: a pure function of the findings
// set, independent of findings order)
// ---------------------------------------------------------------------------

export interface FindingCluster {
  findingKey: string
  file: string
  rule: string
  severity: 'error' | 'warning'
  sampleLine: number
  findingCount: number
  hp: number
}

const BASE_HP_BY_SEVERITY: Record<'error' | 'warning', number> = { error: 100, warning: 50 }

export function calculateHp(severity: 'error' | 'warning', findingCount: number): number {
  return BASE_HP_BY_SEVERITY[severity] * findingCount
}

/** One cluster per (file, rule) pair — same-rule findings in the same file share a boss. */
export function clusterFindings(findings: StaticAnalysisFinding[]): FindingCluster[] {
  const clusters = new Map<
    string,
    { file: string; rule: string; severity: 'error' | 'warning'; sampleLine: number; findingCount: number }
  >()

  for (const finding of findings) {
    const key = `${finding.file}::${finding.rule}`
    const existing = clusters.get(key)
    if (existing == null) {
      clusters.set(key, {
        file: finding.file,
        rule: finding.rule,
        severity: finding.severity,
        sampleLine: finding.line,
        findingCount: 1
      })
    } else {
      existing.findingCount += 1
      // An error anywhere in the cluster outweighs a warning, so the boss
      // reflects the most severe finding it represents.
      if (finding.severity === 'error') existing.severity = 'error'
    }
  }

  return Array.from(clusters.entries())
    .map(([findingKey, cluster]) => ({
      findingKey,
      ...cluster,
      hp: calculateHp(cluster.severity, cluster.findingCount)
    }))
    .sort((a, b) => a.findingKey.localeCompare(b.findingKey))
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function getActiveBosses(db: Database.Database): Boss[] {
  const rows = db.prepare(`SELECT * FROM bosses WHERE status = 'active' ORDER BY finding_key`).all() as BossRow[]
  return rows.map(rowToBoss)
}

export function getAllBosses(db: Database.Database): Boss[] {
  const rows = db.prepare(`SELECT * FROM bosses ORDER BY finding_key`).all() as BossRow[]
  return rows.map(rowToBoss)
}

function recordBossXp(globalDb: Database.Database, bossId: string, projectId: string, xpEarned: number): void {
  globalDb
    .prepare('INSERT INTO boss_xp (id, boss_id, project_id, xp_earned, completed_at) VALUES (?, ?, ?, ?, ?)')
    .run(crypto.randomUUID(), bossId, projectId, xpEarned, Date.now())
}

export function getTotalBossXp(globalDb: Database.Database): number {
  const row = globalDb.prepare('SELECT SUM(xp_earned) as total FROM boss_xp').get() as { total: number | null }
  return row.total ?? 0
}

export interface SyncResult {
  spawned: Boss[]
  defeated: Boss[]
}

/**
 * Diffs the current findings set against the project's active bosses:
 * resolved findings defeat their boss (awarding Power/XP), new findings
 * spawn new bosses, and unchanged findings leave their boss untouched.
 *
 * M5-02: whoever wires this into a real pipeline run should, right after
 * calling this, pass the returned `spawned` bosses (via
 * `bossToBlameableFinding`) to `held-after-merge.ts`'s
 * `recordMergeAttributionSuggestions(db, projectPath, findings)` — that
 * git-blames each newly-spawned finding's line back to its introducing
 * commit and, if that commit matches a merged run, creates a *suggested*
 * (pending, never auto-applied) "held after merge" attribution.
 */
export function syncBossesForProject(
  db: Database.Database,
  globalDb: Database.Database,
  projectId: string,
  findings: StaticAnalysisFinding[]
): SyncResult {
  const clusters = clusterFindings(findings)
  const clusterKeys = new Set(clusters.map((c) => c.findingKey))
  const existingActive = db.prepare(`SELECT * FROM bosses WHERE status = 'active'`).all() as BossRow[]
  const existingByKey = new Map(existingActive.map((row) => [row.finding_key, row]))

  const spawned: Boss[] = []
  const defeated: Boss[] = []
  const now = Date.now()

  const apply = db.transaction(() => {
    for (const row of existingActive) {
      if (clusterKeys.has(row.finding_key)) continue
      db.prepare(`UPDATE bosses SET status = 'defeated', defeated_at = ? WHERE id = ?`).run(now, row.id)
      recordBossXp(globalDb, row.id, projectId, row.max_hp)
      defeated.push(rowToBoss({ ...row, status: 'defeated', defeated_at: now }))
    }

    for (const cluster of clusters) {
      if (existingByKey.has(cluster.findingKey)) continue
      const id = crypto.randomUUID()
      db.prepare(
        `INSERT INTO bosses
           (id, finding_key, file, rule, severity, sample_line, finding_count, max_hp, current_hp, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
      ).run(
        id,
        cluster.findingKey,
        cluster.file,
        cluster.rule,
        cluster.severity,
        cluster.sampleLine,
        cluster.findingCount,
        cluster.hp,
        cluster.hp,
        now
      )
      spawned.push({
        id,
        findingKey: cluster.findingKey,
        file: cluster.file,
        rule: cluster.rule,
        severity: cluster.severity,
        sampleLine: cluster.sampleLine,
        findingCount: cluster.findingCount,
        maxHp: cluster.hp,
        currentHp: cluster.hp,
        status: 'active',
        createdAt: now,
        defeatedAt: null
      })
    }
  })
  apply()

  return { spawned, defeated }
}

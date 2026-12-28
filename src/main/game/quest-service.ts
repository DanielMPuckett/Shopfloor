import type Database from 'better-sqlite3'

export type QuestStatus = 'backlog' | 'active' | 'cleared'

export interface Quest {
  id: string
  projectId: string
  title: string
  description: string
  source: string | null
  criteria: string | null
  status: QuestStatus
  xpReward: number
  createdAt: number
  completedAt: number | null
}

export interface QuestProgress {
  questId: string
  linkedRuns: number
  succeededRuns: number
}

// ---------------------------------------------------------------------------
// Row type
// ---------------------------------------------------------------------------

interface QuestRow {
  id: string
  project_id: string
  title: string
  description: string | null
  source: string | null
  criteria: string | null
  status: string
  xp_reward: number
  created_at: number
  completed_at: number | null
}

function rowToQuest(row: QuestRow): Quest {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description ?? '',
    source: row.source,
    criteria: row.criteria,
    status: row.status as QuestStatus,
    xpReward: row.xp_reward,
    createdAt: row.created_at,
    completedAt: row.completed_at
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function createQuest(
  db: Database.Database,
  input: {
    projectId: string
    title: string
    description?: string | null
    source?: string | null
    criteria?: string | null
    xpReward?: number
  }
): Quest {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    `INSERT INTO quests (id, project_id, title, description, source, criteria, status, xp_reward, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'backlog', ?, ?)`
  ).run(
    id,
    input.projectId,
    input.title,
    input.description ?? null,
    input.source ?? null,
    input.criteria ?? null,
    input.xpReward ?? 100,
    now
  )
  const row = db.prepare('SELECT * FROM quests WHERE id = ?').get(id) as QuestRow
  return rowToQuest(row)
}

export function updateQuestStatus(
  db: Database.Database,
  questId: string,
  status: QuestStatus
): Quest {
  const apply = db.transaction(() => {
    // Enforce max 1 Active quest per project: demote the current active quest to backlog first
    if (status === 'active') {
      const alreadyActive = db
        .prepare(
          `SELECT id FROM quests
           WHERE project_id = (SELECT project_id FROM quests WHERE id = ?)
             AND status = 'active'
             AND id != ?`
        )
        .get(questId, questId) as { id: string } | undefined

      if (alreadyActive != null) {
        db.prepare(`UPDATE quests SET status = 'backlog', completed_at = NULL WHERE id = ?`).run(
          alreadyActive.id
        )
      }
    }

    const completedAt = status === 'cleared' ? Date.now() : null
    if (status === 'cleared') {
      db.prepare(`UPDATE quests SET status = ?, completed_at = ? WHERE id = ?`).run(
        status,
        completedAt,
        questId
      )
    } else {
      db.prepare(`UPDATE quests SET status = ?, completed_at = NULL WHERE id = ?`).run(
        status,
        questId
      )
    }
  })

  apply()
  const row = db.prepare('SELECT * FROM quests WHERE id = ?').get(questId) as QuestRow
  return rowToQuest(row)
}

export function updateQuestFields(
  db: Database.Database,
  questId: string,
  fields: {
    title?: string
    description?: string
    source?: string
    criteria?: string
    xpReward?: number
  }
): Quest {
  if (fields.title !== undefined) {
    db.prepare(`UPDATE quests SET title = ? WHERE id = ?`).run(fields.title, questId)
  }
  if (fields.description !== undefined) {
    db.prepare(`UPDATE quests SET description = ? WHERE id = ?`).run(fields.description, questId)
  }
  if (fields.source !== undefined) {
    db.prepare(`UPDATE quests SET source = ? WHERE id = ?`).run(fields.source, questId)
  }
  if (fields.criteria !== undefined) {
    db.prepare(`UPDATE quests SET criteria = ? WHERE id = ?`).run(fields.criteria, questId)
  }
  if (fields.xpReward !== undefined) {
    db.prepare(`UPDATE quests SET xp_reward = ? WHERE id = ?`).run(fields.xpReward, questId)
  }
  const row = db.prepare('SELECT * FROM quests WHERE id = ?').get(questId) as QuestRow
  return rowToQuest(row)
}

export function deleteQuest(db: Database.Database, questId: string): void {
  // quest_runs has ON DELETE CASCADE on quest_id FK, so rows are removed automatically
  db.prepare(`DELETE FROM quests WHERE id = ?`).run(questId)
}

export function listQuestsForProject(db: Database.Database, projectId: string): Quest[] {
  const rows = db
    .prepare(`SELECT * FROM quests WHERE project_id = ? ORDER BY created_at ASC`)
    .all(projectId) as QuestRow[]
  return rows.map(rowToQuest)
}

export function linkRunToQuest(db: Database.Database, questId: string, runId: string): void {
  db.prepare(
    `INSERT OR IGNORE INTO quest_runs (quest_id, run_id) VALUES (?, ?)`
  ).run(questId, runId)
}

export function unlinkRunFromQuest(db: Database.Database, questId: string, runId: string): void {
  db.prepare(`DELETE FROM quest_runs WHERE quest_id = ? AND run_id = ?`).run(questId, runId)
}

export function getQuestProgress(db: Database.Database, questId: string): QuestProgress {
  const result = db
    .prepare(
      `SELECT COUNT(*) as linked_runs,
              SUM(CASE WHEN r.status = 'success' AND r.no_changes = 0 THEN 1 ELSE 0 END) as succeeded_runs
       FROM quest_runs qr
       JOIN runs r ON r.id = qr.run_id
       WHERE qr.quest_id = ?`
    )
    .get(questId) as { linked_runs: number; succeeded_runs: number | null }

  return {
    questId,
    linkedRuns: result.linked_runs,
    succeededRuns: result.succeeded_runs ?? 0
  }
}

export function checkAndAutoClearQuest(db: Database.Database, questId: string): boolean {
  const progress = getQuestProgress(db, questId)
  if (progress.linkedRuns === 0) return false
  if (progress.succeededRuns !== progress.linkedRuns) return false

  const questRow = db.prepare(`SELECT status FROM quests WHERE id = ?`).get(questId) as
    | { status: string }
    | undefined
  if (questRow?.status === 'cleared') return false

  db.prepare(`UPDATE quests SET status = 'cleared', completed_at = ? WHERE id = ?`).run(
    Date.now(),
    questId
  )
  return true
}

export function getQuestById(db: Database.Database, questId: string): Quest | null {
  const row = db.prepare('SELECT * FROM quests WHERE id = ?').get(questId) as QuestRow | undefined
  return row != null ? rowToQuest(row) : null
}

export function checkAndAutoClearQuestsForRun(
  db: Database.Database,
  runId: string
): string[] {
  const rows = db
    .prepare(`SELECT quest_id FROM quest_runs WHERE run_id = ?`)
    .all(runId) as { quest_id: string }[]

  const cleared: string[] = []
  for (const { quest_id } of rows) {
    if (checkAndAutoClearQuest(db, quest_id)) {
      cleared.push(quest_id)
    }
  }
  return cleared
}

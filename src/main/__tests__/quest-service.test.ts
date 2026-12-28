import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi } from 'vitest'
import { getDatabase } from '../db/database'
import {
  createQuest,
  updateQuestStatus,
  listQuestsForProject,
  linkRunToQuest,
  unlinkRunFromQuest,
  deleteQuest,
  checkAndAutoClearQuestsForRun
} from '../game/quest-service'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') }
}))

function makeDb() {
  const db = getDatabase(':memory:', 'project')
  db.prepare(
    `INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p1', 'Test', '/test', 1, 1)`
  ).run()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, status, created_at, updated_at)
     VALUES ('t1', 'p1', 'Task', 'pending', 1, 1)`
  ).run()
  return db
}

function seedRun(db: ReturnType<typeof makeDb>, runId: string, status = 'running') {
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES (?, 't1', ?)`).run(runId, status)
}

describe('quest-service', () => {
  describe('createQuest', () => {
    it('creates a quest with status=backlog and generated UUID', () => {
      const db = makeDb()
      const q = createQuest(db, { projectId: 'p1', title: 'Fix auth' })
      expect(q.id).toMatch(/^[0-9a-f-]{36}$/)
      expect(q.status).toBe('backlog')
      expect(q.title).toBe('Fix auth')
      expect(q.projectId).toBe('p1')
      expect(q.xpReward).toBe(100)
      expect(q.completedAt).toBeNull()
      db.close()
    })

    it('accepts custom xpReward and optional fields', () => {
      const db = makeDb()
      const q = createQuest(db, {
        projectId: 'p1',
        title: 'Migrate DB',
        description: 'Move to Postgres',
        source: 'PRD-42',
        criteria: 'All migrations pass',
        xpReward: 250
      })
      expect(q.xpReward).toBe(250)
      expect(q.description).toBe('Move to Postgres')
      expect(q.source).toBe('PRD-42')
      db.close()
    })
  })

  describe('updateQuestStatus', () => {
    it('transitions backlog → active', () => {
      const db = makeDb()
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      const updated = updateQuestStatus(db, q.id, 'active')
      expect(updated.status).toBe('active')
      expect(updated.completedAt).toBeNull()
      db.close()
    })

    it('sets completedAt when clearing', () => {
      const db = makeDb()
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      const before = Date.now()
      const updated = updateQuestStatus(db, q.id, 'cleared')
      expect(updated.status).toBe('cleared')
      expect(updated.completedAt).toBeGreaterThanOrEqual(before)
      db.close()
    })

    it('clears completedAt when moving back to active', () => {
      const db = makeDb()
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      updateQuestStatus(db, q.id, 'cleared')
      const updated = updateQuestStatus(db, q.id, 'active')
      expect(updated.completedAt).toBeNull()
      db.close()
    })

    it('moving a second quest to active demotes the first back to backlog', () => {
      const db = makeDb()
      const q1 = createQuest(db, { projectId: 'p1', title: 'Quest 1' })
      const q2 = createQuest(db, { projectId: 'p1', title: 'Quest 2' })
      updateQuestStatus(db, q1.id, 'active')
      updateQuestStatus(db, q2.id, 'active')
      const quests = listQuestsForProject(db, 'p1')
      const first = defined(quests.find((q) => q.id === q1.id))
      const second = defined(quests.find((q) => q.id === q2.id))
      expect(second.status).toBe('active')
      expect(first.status).toBe('backlog')
      expect(first.completedAt).toBeNull()
      db.close()
    })
  })

  describe('linkRunToQuest', () => {
    it('inserts a quest_runs row', () => {
      const db = makeDb()
      seedRun(db, 'r1')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      linkRunToQuest(db, q.id, 'r1')
      const count = (db.prepare('SELECT COUNT(*) as c FROM quest_runs WHERE quest_id = ?').get(q.id) as { c: number }).c
      expect(count).toBe(1)
      db.close()
    })

    it('calling twice is a no-op (not an error)', () => {
      const db = makeDb()
      seedRun(db, 'r1')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      linkRunToQuest(db, q.id, 'r1')
      expect(() => linkRunToQuest(db, q.id, 'r1')).not.toThrow()
      const count = (db.prepare('SELECT COUNT(*) as c FROM quest_runs WHERE quest_id = ?').get(q.id) as { c: number }).c
      expect(count).toBe(1)
      db.close()
    })
  })

  describe('unlinkRunFromQuest', () => {
    it('removes the quest_runs row', () => {
      const db = makeDb()
      seedRun(db, 'r1')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      linkRunToQuest(db, q.id, 'r1')
      unlinkRunFromQuest(db, q.id, 'r1')
      const count = (db.prepare('SELECT COUNT(*) as c FROM quest_runs WHERE quest_id = ?').get(q.id) as { c: number }).c
      expect(count).toBe(0)
      db.close()
    })
  })

  describe('deleteQuest', () => {
    it('removes quest and cascades to quest_runs', () => {
      const db = makeDb()
      seedRun(db, 'r1')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      linkRunToQuest(db, q.id, 'r1')
      deleteQuest(db, q.id)
      const qCount = (db.prepare('SELECT COUNT(*) as c FROM quests WHERE id = ?').get(q.id) as { c: number }).c
      const qrCount = (db.prepare('SELECT COUNT(*) as c FROM quest_runs WHERE quest_id = ?').get(q.id) as { c: number }).c
      expect(qCount).toBe(0)
      expect(qrCount).toBe(0)
      db.close()
    })
  })

  describe('listQuestsForProject', () => {
    it('returns quests in created_at ASC order', async () => {
      const db = makeDb()
      const q1 = createQuest(db, { projectId: 'p1', title: 'First' })
      await new Promise((r) => setTimeout(r, 5))
      const q2 = createQuest(db, { projectId: 'p1', title: 'Second' })
      const list = listQuestsForProject(db, 'p1')
      expect(list[0].id).toBe(q1.id)
      expect(list[1].id).toBe(q2.id)
      db.close()
    })

    it('returns empty array for project with no quests', () => {
      const db = makeDb()
      expect(listQuestsForProject(db, 'p1')).toHaveLength(0)
      db.close()
    })
  })

  describe('checkAndAutoClearQuestsForRun', () => {
    it('does NOT clear quest with 0 linked runs', () => {
      const db = makeDb()
      seedRun(db, 'r1', 'success')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      // quest has no runs linked — link r1 to something else but not this quest
      const cleared = checkAndAutoClearQuestsForRun(db, 'r1')
      expect(cleared).toHaveLength(0)
      const row = db.prepare('SELECT status FROM quests WHERE id = ?').get(q.id) as { status: string }
      expect(row.status).toBe('backlog')
      db.close()
    })

    it('does NOT clear quest when run failed', () => {
      const db = makeDb()
      seedRun(db, 'r1', 'failed')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      linkRunToQuest(db, q.id, 'r1')
      const cleared = checkAndAutoClearQuestsForRun(db, 'r1')
      expect(cleared).toHaveLength(0)
      db.close()
    })

    it('clears quest when all linked runs succeeded', () => {
      const db = makeDb()
      seedRun(db, 'r1', 'success')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      linkRunToQuest(db, q.id, 'r1')
      const cleared = checkAndAutoClearQuestsForRun(db, 'r1')
      expect(cleared).toContain(q.id)
      const row = db.prepare('SELECT status FROM quests WHERE id = ?').get(q.id) as { status: string }
      expect(row.status).toBe('cleared')
      db.close()
    })

    it('does NOT clear quest with 1 succeeded and 1 failed run', () => {
      const db = makeDb()
      seedRun(db, 'r1', 'success')
      seedRun(db, 'r2', 'failed')
      const q = createQuest(db, { projectId: 'p1', title: 'T' })
      linkRunToQuest(db, q.id, 'r1')
      linkRunToQuest(db, q.id, 'r2')
      const cleared = checkAndAutoClearQuestsForRun(db, 'r1')
      expect(cleared).toHaveLength(0)
      db.close()
    })

    it('returns IDs of cleared quests', () => {
      const db = makeDb()
      seedRun(db, 'r1', 'success')
      const q1 = createQuest(db, { projectId: 'p1', title: 'A' })
      const q2 = createQuest(db, { projectId: 'p1', title: 'B' })
      linkRunToQuest(db, q1.id, 'r1')
      linkRunToQuest(db, q2.id, 'r1')
      const cleared = checkAndAutoClearQuestsForRun(db, 'r1')
      expect(cleared).toHaveLength(2)
      expect(cleared).toContain(q1.id)
      expect(cleared).toContain(q2.id)
      db.close()
    })
  })
})

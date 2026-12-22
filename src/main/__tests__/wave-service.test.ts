import { describe, it, expect, vi } from 'vitest'
import { getDatabase } from '../db/database'
import { startWaveStep, completeWaveStep, getWaveSteps, getWaveSummary } from '../game/wave-service'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') }
}))

function makeDb() {
  const db = getDatabase(':memory:', 'project')
  // Seed a project, task, and run so foreign keys hold
  db.prepare(
    `INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p1', 'Test', '/test', 1, 1)`
  ).run()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, status, created_at, updated_at)
     VALUES ('t1', 'p1', 'Task', 'pending', 1, 1)`
  ).run()
  db.prepare(
    `INSERT INTO runs (id, task_id, status) VALUES ('r1', 't1', 'running')`
  ).run()
  return db
}

describe('wave-service', () => {
  describe('startWaveStep', () => {
    it('inserts a row with status=running', () => {
      const db = makeDb()
      const id = startWaveStep(db, 'r1', 'invoke-spec', 'invoke-model')
      const row = db.prepare('SELECT * FROM wave_steps WHERE id = ?').get(id) as Record<string, unknown>
      expect(row.status).toBe('running')
      expect(row.step_name).toBe('invoke-spec')
      expect(row.step_type).toBe('invoke-model')
      expect(row.started_at).toBeTypeOf('number')
      db.close()
    })
  })

  describe('completeWaveStep', () => {
    it('updates status to complete and sets duration and tokens on success', () => {
      const db = makeDb()
      const id = startWaveStep(db, 'r1', 'invoke-spec', 'invoke-model')
      completeWaveStep(db, id, true, 100, 200)
      const row = db.prepare('SELECT * FROM wave_steps WHERE id = ?').get(id) as Record<string, unknown>
      expect(row.status).toBe('complete')
      expect(row.input_tokens).toBe(100)
      expect(row.output_tokens).toBe(200)
      expect(typeof row.duration_ms).toBe('number')
      expect(row.completed_at).toBeTypeOf('number')
      db.close()
    })

    it('updates status to failed on failure', () => {
      const db = makeDb()
      const id = startWaveStep(db, 'r1', 'run-tests', 'run-tests')
      completeWaveStep(db, id, false, null, null)
      const row = db.prepare('SELECT * FROM wave_steps WHERE id = ?').get(id) as Record<string, unknown>
      expect(row.status).toBe('failed')
      expect(row.input_tokens).toBeNull()
      db.close()
    })
  })

  describe('getWaveSteps', () => {
    it('returns all steps for a run ordered by started_at', () => {
      const db = makeDb()
      startWaveStep(db, 'r1', 'step-a', 'invoke-model')
      startWaveStep(db, 'r1', 'step-b', 'run-shell')
      const steps = getWaveSteps(db, 'r1')
      expect(steps).toHaveLength(2)
      expect(steps[0].stepName).toBe('step-a')
      expect(steps[1].stepName).toBe('step-b')
      db.close()
    })

    it('returns empty array for unknown runId', () => {
      const db = makeDb()
      expect(getWaveSteps(db, 'missing')).toHaveLength(0)
      db.close()
    })
  })

  describe('getWaveSummary', () => {
    it('returns correct totals and null previousWave for first run', () => {
      const db = makeDb()
      const id1 = startWaveStep(db, 'r1', 'step-a', 'invoke-model')
      completeWaveStep(db, id1, true, 50, 80)
      const id2 = startWaveStep(db, 'r1', 'step-b', 'invoke-model')
      completeWaveStep(db, id2, true, 30, 40)

      const summary = getWaveSummary(db, 'r1', 'p1', 'default')
      expect(summary.runId).toBe('r1')
      expect(summary.totalInputTokens).toBe(80)
      expect(summary.totalOutputTokens).toBe(120)
      expect(summary.steps).toHaveLength(2)
      expect(summary.previousWave).toBeNull()
      db.close()
    })

    it('returns previousWave data when a prior successful run exists', () => {
      const db = makeDb()
      // Complete run r1 as a previous wave
      db.prepare(`UPDATE runs SET status = 'success', completed_at = ? WHERE id = 'r1'`).run(Date.now() - 1000)
      const prevId = startWaveStep(db, 'r1', 'step-a', 'invoke-model')
      completeWaveStep(db, prevId, true, 100, 150)

      // Create a second run
      db.prepare(`INSERT INTO runs (id, task_id, status) VALUES ('r2', 't1', 'running')`).run()
      const curId = startWaveStep(db, 'r2', 'step-a', 'invoke-model')
      completeWaveStep(db, curId, true, 60, 90)

      const summary = getWaveSummary(db, 'r2', 'p1', 'default')
      expect(summary.previousWave).not.toBeNull()
      expect(summary.previousWave?.totalInputTokens).toBe(100)
      expect(summary.previousWave?.totalOutputTokens).toBe(150)
      db.close()
    })
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getDatabase } from '../db/database'

vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))

vi.mock('../providers/registry', () => ({
  providerRegistry: { get: vi.fn() }
}))

import { providerRegistry } from '../providers/registry'
import {
  buildTranscript,
  gradeRun,
  saveGradeResults,
  getGradesForRun,
  getMostRecentGradedRunId,
  getGradeHistory,
  recordTriggerAction,
  isGradeBelow
} from '../game/grading-engine'

const mockGetProvider = vi.mocked(providerRegistry.get)

function makeDb() {
  const db = getDatabase(':memory:')
  db.prepare(
    `INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('proj-1', 'Proj', '/p', 0, 0)`
  ).run()
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES ('task-1', 'proj-1', 'Task', '', 'pending', 0, 0)`
  ).run()
  db.prepare(`INSERT INTO runs (id, task_id, status) VALUES ('run-1', 'task-1', 'success')`).run()
  return db
}

async function* tokens(chunks: string[]) {
  for (const c of chunks) yield { type: 'token' as const, content: c, timestamp: Date.now() }
}

describe('buildTranscript', () => {
  it('reads agent_messages for a run in timestamp order', () => {
    const db = makeDb()
    db.prepare(
      `INSERT INTO agent_messages (id, run_id, step_name, role, type, content, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('m1', 'run-1', 'agent', 'assistant', 'token', 'first', 100)
    db.prepare(
      `INSERT INTO agent_messages (id, run_id, step_name, role, type, content, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run('m2', 'run-1', 'agent', 'assistant', 'token', 'second', 200)

    const transcript = buildTranscript(db, 'run-1')
    expect(transcript).toBe('[agent] assistant (token): first\n[agent] assistant (token): second')
  })
})

describe('gradeRun', () => {
  beforeEach(() => {
    mockGetProvider.mockReset()
  })

  it('parses a valid JSON grade response into DimensionGrade[]', async () => {
    mockGetProvider.mockReturnValue({
      name: 'ollama',
      execute: () =>
        tokens([
          JSON.stringify([
            { dimension: 'spec_adherence', grade: 'B', rationale: 'Mostly on spec' },
            { dimension: 'code_quality', grade: 'A', rationale: 'Clean' }
          ])
        ])
    })

    const grades = await gradeRun('transcript text', ['spec_adherence', 'code_quality'], 'ollama/llama3')

    expect(grades).toEqual([
      { dimension: 'spec_adherence', grade: 'B', rationale: 'Mostly on spec' },
      { dimension: 'code_quality', grade: 'A', rationale: 'Clean' }
    ])
  })

  it('strips markdown code fences before parsing', async () => {
    mockGetProvider.mockReturnValue({
      name: 'ollama',
      execute: () =>
        tokens(['```json\n', JSON.stringify([{ dimension: 'd1', grade: 'C', rationale: 'ok' }]), '\n```'])
    })

    const grades = await gradeRun('transcript', ['d1'], 'ollama/llama3')
    expect(grades).toEqual([{ dimension: 'd1', grade: 'C', rationale: 'ok' }])
  })

  it('drops entries with an invalid grade letter', async () => {
    mockGetProvider.mockReturnValue({
      name: 'ollama',
      execute: () =>
        tokens([
          JSON.stringify([
            { dimension: 'd1', grade: 'Z', rationale: 'bad' },
            { dimension: 'd2', grade: 'A', rationale: 'good' }
          ])
        ])
    })

    const grades = await gradeRun('transcript', ['d1', 'd2'], 'ollama/llama3')
    expect(grades).toEqual([{ dimension: 'd2', grade: 'A', rationale: 'good' }])
  })

  it('returns an empty array with no dimensions, without calling the provider', async () => {
    const grades = await gradeRun('transcript', [], 'ollama/llama3')
    expect(grades).toEqual([])
    expect(mockGetProvider).not.toHaveBeenCalled()
  })

  it('throws when the model string names an unregistered provider', async () => {
    mockGetProvider.mockReturnValue(undefined)
    await expect(gradeRun('transcript', ['d1'], 'unknownprovider/model')).rejects.toThrow(
      /Unknown provider/
    )
  })
})

describe('saveGradeResults / getGradesForRun / getMostRecentGradedRunId', () => {
  it('round-trips grade results through the database', () => {
    const db = makeDb()
    saveGradeResults(db, 'run-1', [{ dimension: 'd1', grade: 'B', rationale: 'fine' }])

    expect(getGradesForRun(db, 'run-1')).toEqual([{ dimension: 'd1', grade: 'B', rationale: 'fine' }])
    expect(getMostRecentGradedRunId(db)).toBe('run-1')
  })

  it('returns null from getMostRecentGradedRunId when nothing has been graded', () => {
    const db = makeDb()
    expect(getMostRecentGradedRunId(db)).toBeNull()
  })
})

describe('getGradeHistory', () => {
  it('returns points for a dimension oldest-first', () => {
    const db = makeDb()
    db.prepare(
      `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run('g1', 'run-1', 'spec_adherence', 'D', 'r1', 200)
    db.prepare(
      `INSERT INTO grade_results (id, run_id, dimension, grade, rationale, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run('g2', 'run-1', 'spec_adherence', 'A', 'r2', 100)

    expect(getGradeHistory(db, 'spec_adherence')).toEqual([
      { runId: 'run-1', grade: 'A', createdAt: 100 },
      { runId: 'run-1', grade: 'D', createdAt: 200 }
    ])
  })

  it('returns an empty array for a dimension with no grades', () => {
    const db = makeDb()
    expect(getGradeHistory(db, 'unseen')).toEqual([])
  })
})

describe('recordTriggerAction', () => {
  it('sets trigger_action on the matching grade_results row', () => {
    const db = makeDb()
    saveGradeResults(db, 'run-1', [{ dimension: 'd1', grade: 'D', rationale: 'r' }])
    recordTriggerAction(db, 'run-1', 'd1', 'notify_user')

    const row = db.prepare('SELECT trigger_action FROM grade_results WHERE run_id = ? AND dimension = ?').get(
      'run-1',
      'd1'
    ) as { trigger_action: string | null }
    expect(row.trigger_action).toBe('notify_user')
  })
})

describe('isGradeBelow', () => {
  it('treats a worse letter grade as below a better threshold', () => {
    expect(isGradeBelow('D', 'C')).toBe(true)
    expect(isGradeBelow('A', 'C')).toBe(false)
    expect(isGradeBelow('C', 'C')).toBe(false)
  })
})

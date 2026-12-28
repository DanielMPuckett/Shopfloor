import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'

// ---------------------------------------------------------------------------
// Mock child_process.execFile so `findIntroducingCommitSha`'s git-blame
// invocation is fully controllable — same convention as worktree.test.ts.
// ---------------------------------------------------------------------------
const mockExecFile = vi.fn()
vi.mock('child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args)
}))

function setupExecFileMock(stdout: string | null): void {
  mockExecFile.mockImplementation((...args: unknown[]) => {
    const callback = args[args.length - 1] as (
      err: Error | null,
      out?: { stdout: string; stderr: string }
    ) => void
    if (stdout == null) {
      callback(new Error('git blame failed'))
    } else {
      callback(null, { stdout, stderr: '' })
    }
  })
}

import {
  recordRunMerge,
  getRunMerge,
  findRunIdForMergeCommit,
  getRunIdForBranch,
  listMergedRuns,
  flagHeldAfterMergeManually,
  suggestHeldAfterMergeFromBlame,
  getHeldAfterMergeFlags,
  getPendingSuggestions,
  confirmSuggestedFlag,
  rejectSuggestedFlag,
  isHeldAfterMerge,
  findIntroducingCommitSha,
  recordMergeAttributionSuggestions
} from '../game/held-after-merge'

function seedTaskAndRun(db: Database.Database, taskId: string, runId: string, branchName: string | null = null): void {
  const now = Date.now()
  db.prepare(
    `INSERT OR IGNORE INTO projects (id, name, path, created_at, updated_at) VALUES ('proj-1', 'p', '/proj-1', ?, ?)`
  ).run(now, now)
  db.prepare(
    `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
     VALUES (?, 'proj-1', 't', '', 'pending', ?, ?)`
  ).run(taskId, now, now)
  db.prepare(`INSERT INTO runs (id, task_id, status, branch_name) VALUES (?, ?, 'success', ?)`).run(
    runId,
    taskId,
    branchName
  )
}

describe('held-after-merge: run_merges', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:', 'project')
    seedTaskAndRun(db, 'task-1', 'run-1', 'shopfloor/run-abc12345')
  })

  it('persists and reads back a merge SHA against a run', () => {
    recordRunMerge(db, 'run-1', 'sha-123')
    const merge = getRunMerge(db, 'run-1')
    expect(merge?.runId).toBe('run-1')
    expect(merge?.mergeCommitSha).toBe('sha-123')
    expect(typeof merge?.mergedAt).toBe('number')
  })

  it('returns null for a run that was never merged', () => {
    expect(getRunMerge(db, 'run-1')).toBeNull()
  })

  it('upserts on repeat calls for the same run (one row per run, not an append-only log)', () => {
    recordRunMerge(db, 'run-1', 'sha-first', 1000)
    recordRunMerge(db, 'run-1', 'sha-second', 2000)
    expect(getRunMerge(db, 'run-1')).toEqual({ runId: 'run-1', mergeCommitSha: 'sha-second', mergedAt: 2000 })
  })

  it('resolves a run id from its merge commit sha (reverse lookup for git-blame attribution)', () => {
    recordRunMerge(db, 'run-1', 'sha-abc')
    expect(findRunIdForMergeCommit(db, 'sha-abc')).toBe('run-1')
    expect(findRunIdForMergeCommit(db, 'sha-unrelated')).toBeNull()
  })

  it('resolves a run id from its branch name (the merge handler\'s headRef resolution path)', () => {
    expect(getRunIdForBranch(db, 'shopfloor/run-abc12345')).toBe('run-1')
    expect(getRunIdForBranch(db, 'some-other-branch')).toBeNull()
  })

  it('lists merged runs with their task title, most recent first', () => {
    seedTaskAndRun(db, 'task-2', 'run-2', 'shopfloor/run-def')
    recordRunMerge(db, 'run-1', 'sha-1', 1000)
    recordRunMerge(db, 'run-2', 'sha-2', 2000)
    const list = listMergedRuns(db)
    expect(list.map((r) => r.runId)).toEqual(['run-2', 'run-1'])
  })
})

describe('held-after-merge: manual flag', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:', 'project')
    seedTaskAndRun(db, 'task-1', 'run-1')
    recordRunMerge(db, 'run-1', 'sha-1')
  })

  it('flags a run as held after merge immediately (no confirm step)', () => {
    const flag = flagHeldAfterMergeManually(db, 'run-1', 'reverted in #42')
    expect(flag.source).toBe('manual')
    expect(flag.status).toBe('active')
    expect(isHeldAfterMerge(db, 'run-1')).toBe(true)
  })

  it('is idempotent — re-flagging the same run updates rationale instead of erroring', () => {
    flagHeldAfterMergeManually(db, 'run-1', 'first reason')
    const second = flagHeldAfterMergeManually(db, 'run-1', 'second reason')
    expect(second.rationale).toBe('second reason')
    expect(getHeldAfterMergeFlags(db, 'run-1')).toHaveLength(1)
  })
})

describe('held-after-merge: suggested (git-blame) path', () => {
  let db: Database.Database

  beforeEach(() => {
    db = getDatabase(':memory:', 'project')
    seedTaskAndRun(db, 'task-1', 'run-1')
    recordRunMerge(db, 'run-1', 'sha-1')
  })

  it('creates a pending suggestion that does not count as held until confirmed', () => {
    const flag = suggestHeldAfterMergeFromBlame(db, 'run-1', 'blamed to sha-1')
    expect(flag?.status).toBe('pending')
    expect(isHeldAfterMerge(db, 'run-1')).toBe(false)
    expect(getPendingSuggestions(db)).toHaveLength(1)
  })

  it('confirming a suggestion makes it count as held', () => {
    const flag = defined(suggestHeldAfterMergeFromBlame(db, 'run-1', 'blamed to sha-1'))
    confirmSuggestedFlag(db, flag.id)
    expect(isHeldAfterMerge(db, 'run-1')).toBe(true)
    expect(getPendingSuggestions(db)).toHaveLength(0)
  })

  it('rejecting a suggestion discards it — never counts as held, and the list drops it', () => {
    const flag = defined(suggestHeldAfterMergeFromBlame(db, 'run-1', 'blamed to sha-1'))
    rejectSuggestedFlag(db, flag.id)
    expect(isHeldAfterMerge(db, 'run-1')).toBe(false)
    expect(getPendingSuggestions(db)).toHaveLength(0)
    // The row itself is kept (audit trail), just never counted.
    const flags = getHeldAfterMergeFlags(db, 'run-1')
    expect(flags).toHaveLength(1)
    expect(flags[0].status).toBe('rejected')
  })

  it('a rejected suggestion is never silently re-created by a later finding blaming the same run', () => {
    const first = defined(suggestHeldAfterMergeFromBlame(db, 'run-1', 'first finding'))
    rejectSuggestedFlag(db, first.id)

    const second = suggestHeldAfterMergeFromBlame(db, 'run-1', 'second finding, same run')
    expect(second).toBeNull()
    expect(isHeldAfterMerge(db, 'run-1')).toBe(false)
    expect(getHeldAfterMergeFlags(db, 'run-1')).toHaveLength(1)
    expect(getHeldAfterMergeFlags(db, 'run-1')[0].status).toBe('rejected')
  })

  it('manual and suggested flags coexist independently on the same run', () => {
    flagHeldAfterMergeManually(db, 'run-1', 'manual reason')
    const suggested = suggestHeldAfterMergeFromBlame(db, 'run-1', 'suggested reason')
    expect(suggested).not.toBeNull()
    expect(getHeldAfterMergeFlags(db, 'run-1')).toHaveLength(2)
  })
})

describe('findIntroducingCommitSha (git blame)', () => {
  beforeEach(() => {
    mockExecFile.mockReset()
  })

  it('parses the commit sha from git blame --porcelain output', async () => {
    setupExecFileMock('abc123def456abc123def456abc123def456abcd 1 1 1\nauthor Someone\n')
    const sha = await findIntroducingCommitSha('/repo', 'src/a.ts', 10)
    expect(sha).toBe('abc123def456abc123def456abc123def456abcd')
  })

  it('returns null for an uncommitted (all-zero) blame sha', () => {
    setupExecFileMock('0000000000000000000000000000000000000000 1 1 1\n')
    return findIntroducingCommitSha('/repo', 'src/a.ts', 10).then((sha) => expect(sha).toBeNull())
  })

  it('returns null (never throws) when git blame fails', async () => {
    setupExecFileMock(null)
    const sha = await findIntroducingCommitSha('/repo', 'src/a.ts', 10)
    expect(sha).toBeNull()
  })
})

describe('recordMergeAttributionSuggestions (the automatic path end-to-end)', () => {
  let db: Database.Database

  beforeEach(() => {
    mockExecFile.mockReset()
    db = getDatabase(':memory:', 'project')
    seedTaskAndRun(db, 'task-1', 'run-1')
    recordRunMerge(db, 'run-1', 'abc123def456abc123def456abc123def456abcd')
  })

  it('suggests an attribution when a finding blames a line to a known merged run', async () => {
    setupExecFileMock('abc123def456abc123def456abc123def456abcd 1 1 1\n')
    const created = await recordMergeAttributionSuggestions(db, '/repo', [
      { file: 'src/a.ts', line: 10, findingKey: 'src/a.ts::no-unused-vars', rule: 'no-unused-vars' }
    ])
    expect(created).toHaveLength(1)
    expect(created[0].runId).toBe('run-1')
    expect(created[0].status).toBe('pending')
    expect(getPendingSuggestions(db)).toHaveLength(1)
  })

  it('suggests nothing when the blamed commit does not match any merged run', async () => {
    setupExecFileMock('deadbeefdeadbeefdeadbeefdeadbeefdeadbeef 1 1 1\n')
    const created = await recordMergeAttributionSuggestions(db, '/repo', [
      { file: 'src/a.ts', line: 10, findingKey: 'src/a.ts::no-unused-vars', rule: 'no-unused-vars' }
    ])
    expect(created).toHaveLength(0)
    expect(getPendingSuggestions(db)).toHaveLength(0)
  })

  it('never re-suggests a run whose suggestion was already rejected, even from a fresh finding', async () => {
    setupExecFileMock('abc123def456abc123def456abc123def456abcd 1 1 1\n')
    const first = await recordMergeAttributionSuggestions(db, '/repo', [
      { file: 'src/a.ts', line: 10, findingKey: 'src/a.ts::no-unused-vars', rule: 'no-unused-vars' }
    ])
    rejectSuggestedFlag(db, first[0].id)

    const second = await recordMergeAttributionSuggestions(db, '/repo', [
      { file: 'src/b.ts', line: 20, findingKey: 'src/b.ts::no-console', rule: 'no-console' }
    ])
    expect(second).toHaveLength(0)
    expect(isHeldAfterMerge(db, 'run-1')).toBe(false)
  })
})

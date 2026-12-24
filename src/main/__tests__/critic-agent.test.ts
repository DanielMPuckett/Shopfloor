import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getDatabase } from '../db/database'
import {
  generateChallenge,
  getChallengeForRun,
  dismissChallenge,
  submitSolution,
  getTotalXp,
  type GeneratedChallenge
} from '../game/critic-agent'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => ':memory:') }
}))

// Mock child_process.execSync
vi.mock('child_process', () => ({
  execSync: vi.fn()
}))

// Mock providerRegistry
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    getStatuses: vi.fn(),
    get: vi.fn()
  }
}))

import { execSync } from 'child_process'
import { providerRegistry } from '../providers/registry'

const mockExecSync = vi.mocked(execSync)
const mockGetStatuses = vi.mocked(providerRegistry.getStatuses)
const mockGetProvider = vi.mocked(providerRegistry.get)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VALID_CHALLENGE: GeneratedChallenge = {
  challengeType: 'implement',
  title: 'Add error handling to parser',
  contextSnippet: 'function parse(input: string) { return JSON.parse(input) }',
  skeletonCode: '// TODO: add try/catch and return null on error',
  acceptanceTest: null,
  xpReward: 100
}

function makeGlobalDb() {
  return getDatabase(':memory:', 'global')
}

function makeProjectPath() {
  return '/fake/project'
}

function makeProvider(response: string) {
  return {
    name: 'mock',
    execute: async function* () {
      yield { type: 'token' as const, content: response, role: 'assistant' as const, timestamp: Date.now() }
    }
  } as unknown as ReturnType<typeof providerRegistry.get>
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('generateChallenge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns null when git diff is empty', async () => {
    mockExecSync.mockReturnValue('' as unknown as ReturnType<typeof execSync>)
    mockGetStatuses.mockReturnValue([{ name: 'ollama', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify(VALID_CHALLENGE)) as ReturnType<typeof providerRegistry.get>)

    const db = makeGlobalDb()
    const result = await generateChallenge(makeProjectPath(), db, 'proj-1', 'run-1')
    expect(result).toBeNull()
    db.close()
  })

  it('returns null when no provider is online', async () => {
    mockExecSync.mockReturnValue('diff --git a/foo.ts b/foo.ts\n+added line' as unknown as ReturnType<typeof execSync>)
    mockGetStatuses.mockReturnValue([{ name: 'ollama', online: false, checkedAt: Date.now() }])

    const db = makeGlobalDb()
    const result = await generateChallenge(makeProjectPath(), db, 'proj-1', 'run-1', 'ollama/llama3.1:8b')
    expect(result).toBeNull()
    db.close()
  })

  it('returns null when no model is provided', async () => {
    mockExecSync.mockReturnValue('diff --git a/foo.ts b/foo.ts\n+added line' as unknown as ReturnType<typeof execSync>)
    mockGetStatuses.mockReturnValue([{ name: 'ollama', online: true, checkedAt: Date.now() }])

    const db = makeGlobalDb()
    const result = await generateChallenge(makeProjectPath(), db, 'proj-1', 'run-1')
    expect(result).toBeNull()
    db.close()
  })

  it('returns challengeId and inserts row on valid provider response', async () => {
    mockExecSync.mockReturnValue('diff --git a/foo.ts b/foo.ts\n+added line' as unknown as ReturnType<typeof execSync>)
    mockGetStatuses.mockReturnValue([{ name: 'ollama', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider(JSON.stringify(VALID_CHALLENGE)) as ReturnType<typeof providerRegistry.get>)

    const db = makeGlobalDb()
    db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p1', 'P', '/p', 1, 1)`).run()
    db.prepare(`INSERT INTO tasks (id, project_id, title, status, created_at, updated_at) VALUES ('t1', 'p1', 'T', 'pending', 1, 1)`).run()
    db.prepare(`INSERT INTO runs (id, task_id, status) VALUES ('run-1', 't1', 'running')`).run()

    const challengeId = await generateChallenge(makeProjectPath(), db, 'p1', 'run-1', 'ollama/llama3.1:8b')
    expect(challengeId).toBeTypeOf('string')

    const challenge = getChallengeForRun(db, 'run-1')
    expect(challenge).not.toBeNull()
    expect(challenge!.title).toBe(VALID_CHALLENGE.title)
    expect(challenge!.challengeType).toBe('implement')
    expect(challenge!.completed).toBe(false)
    db.close()
  })

  it('returns null and inserts nothing on malformed provider JSON', async () => {
    mockExecSync.mockReturnValue('diff --git a/foo.ts b/foo.ts\n+added line' as unknown as ReturnType<typeof execSync>)
    mockGetStatuses.mockReturnValue([{ name: 'ollama', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('not valid json at all') as ReturnType<typeof providerRegistry.get>)

    const db = makeGlobalDb()
    const result = await generateChallenge(makeProjectPath(), db, 'proj-1', 'run-1', 'ollama/llama3.1:8b')
    expect(result).toBeNull()

    const challenge = getChallengeForRun(db, 'run-1')
    expect(challenge).toBeNull()
    db.close()
  })

  it('handles markdown-wrapped JSON from provider', async () => {
    mockExecSync.mockReturnValue('diff --git a/foo.ts b/foo.ts\n+added line' as unknown as ReturnType<typeof execSync>)
    mockGetStatuses.mockReturnValue([{ name: 'anthropic', online: true, checkedAt: Date.now() }])
    mockGetProvider.mockReturnValue(makeProvider('```json\n' + JSON.stringify(VALID_CHALLENGE) + '\n```') as ReturnType<typeof providerRegistry.get>)

    const db = makeGlobalDb()
    db.prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p1', 'P', '/p', 1, 1)`).run()
    db.prepare(`INSERT INTO tasks (id, project_id, title, status, created_at, updated_at) VALUES ('t1', 'p1', 'T', 'pending', 1, 1)`).run()
    db.prepare(`INSERT INTO runs (id, task_id, status) VALUES ('run-wrap', 't1', 'running')`).run()

    const challengeId = await generateChallenge(makeProjectPath(), db, 'p1', 'run-wrap', 'anthropic/claude-opus-5-5')
    expect(challengeId).toBeTypeOf('string')
    db.close()
  })
})

describe('submitSolution', () => {
  it('passes when acceptanceTest is null', () => {
    const db = makeGlobalDb()
    const challengeId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO mastery_challenges
         (id, run_id, project_id, challenge_type, title, context_snippet, skeleton_code, acceptance_test, xp_reward, completed, created_at)
       VALUES (?, 'r1', 'p1', 'implement', 'T', '', '', NULL, 100, 0, ?)`
    ).run(challengeId, Date.now())

    const result = submitSolution(db, challengeId, 'any code')
    expect(result.passed).toBe(true)
    db.close()
  })

  it('passes when acceptance test does not throw', () => {
    const db = makeGlobalDb()
    const challengeId = crypto.randomUUID()
    // acceptance test that always passes
    const test = `if (true !== true) throw new Error('fail')`
    db.prepare(
      `INSERT INTO mastery_challenges
         (id, run_id, project_id, challenge_type, title, context_snippet, skeleton_code, acceptance_test, xp_reward, completed, created_at)
       VALUES (?, 'r1', 'p1', 'refactor', 'T', '', '', ?, 150, 0, ?)`
    ).run(challengeId, test, Date.now())

    const result = submitSolution(db, challengeId, 'any code')
    expect(result.passed).toBe(true)

    // XP recorded
    expect(getTotalXp(db)).toBe(150)
    db.close()
  })

  it('fails when acceptance test throws', () => {
    const db = makeGlobalDb()
    const challengeId = crypto.randomUUID()
    const test = `throw new Error('wrong answer')`
    db.prepare(
      `INSERT INTO mastery_challenges
         (id, run_id, project_id, challenge_type, title, context_snippet, skeleton_code, acceptance_test, xp_reward, completed, created_at)
       VALUES (?, 'r1', 'p1', 'extend', 'T', '', '', ?, 200, 0, ?)`
    ).run(challengeId, test, Date.now())

    const result = submitSolution(db, challengeId, 'bad code')
    expect(result.passed).toBe(false)
    expect(result.feedback).toContain('wrong answer')

    // No XP recorded
    expect(getTotalXp(db)).toBe(0)
    db.close()
  })

  it('is idempotent — submitting a passing solution twice does not double XP', () => {
    const db = makeGlobalDb()
    const challengeId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO mastery_challenges
         (id, run_id, project_id, challenge_type, title, context_snippet, skeleton_code, acceptance_test, xp_reward, completed, created_at)
       VALUES (?, 'r1', 'p1', 'implement', 'T', '', '', NULL, 50, 0, ?)`
    ).run(challengeId, Date.now())

    submitSolution(db, challengeId, 'code')
    submitSolution(db, challengeId, 'code again')
    expect(getTotalXp(db)).toBe(50)
    db.close()
  })
})

describe('dismissChallenge', () => {
  it('sets dismissed_at', () => {
    const db = makeGlobalDb()
    const challengeId = crypto.randomUUID()
    db.prepare(
      `INSERT INTO mastery_challenges
         (id, run_id, project_id, challenge_type, title, context_snippet, skeleton_code, acceptance_test, xp_reward, completed, created_at)
       VALUES (?, 'r1', 'p1', 'implement', 'T', '', '', NULL, 100, 0, ?)`
    ).run(challengeId, Date.now())

    dismissChallenge(db, challengeId)
    const row = db.prepare('SELECT dismissed_at FROM mastery_challenges WHERE id = ?').get(challengeId) as { dismissed_at: number | null }
    expect(row.dismissed_at).toBeTypeOf('number')
    db.close()
  })
})

describe('getTotalXp', () => {
  it('returns 0 with no rows', () => {
    const db = makeGlobalDb()
    expect(getTotalXp(db)).toBe(0)
    db.close()
  })
})

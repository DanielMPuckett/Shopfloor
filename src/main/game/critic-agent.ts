import { execSync } from 'child_process'
import vm from 'vm'
import type Database from 'better-sqlite3'
import { providerRegistry } from '../providers/registry'
import type { MasteryChallenge } from '../../shared/ipc-types'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface GeneratedChallenge {
  challengeType: 'implement' | 'refactor' | 'extend'
  title: string
  contextSnippet: string
  skeletonCode: string
  acceptanceTest: string | null
  xpReward: number
}

interface MasteryChallengeRow {
  id: string
  run_id: string
  project_id: string
  challenge_type: string
  title: string
  context_snippet: string
  skeleton_code: string
  acceptance_test: string | null
  xp_reward: number
  completed: number
  dismissed_at: number | null
  created_at: number
}

function rowToChallenge(row: MasteryChallengeRow): MasteryChallenge {
  return {
    id: row.id,
    runId: row.run_id,
    projectId: row.project_id,
    challengeType: row.challenge_type as MasteryChallenge['challengeType'],
    title: row.title,
    contextSnippet: row.context_snippet,
    skeletonCode: row.skeleton_code,
    acceptanceTest: row.acceptance_test,
    xpReward: row.xp_reward,
    completed: row.completed === 1,
    dismissedAt: row.dismissed_at,
    createdAt: row.created_at
  }
}

// ---------------------------------------------------------------------------
// Challenge generation
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a coding instructor. Given a git diff, generate a hands-on coding challenge.
Return valid JSON only, no prose. Schema:
{
  "challengeType": "implement" | "refactor" | "extend",
  "title": string,
  "contextSnippet": string (the most relevant changed code, max 20 lines),
  "skeletonCode": string (the task the student must complete),
  "acceptanceTest": string | null (a runnable JS/TS snippet that imports the student's code and throws if wrong),
  "xpReward": number
}`

export async function generateChallenge(
  projectPath: string,
  globalDb: Database.Database,
  projectId: string,
  runId: string,
  model?: string
): Promise<string | null> {
  // 1. Get git diff
  let diff: string
  try {
    diff = execSync('git diff HEAD~1', { cwd: projectPath, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
  if (!diff) return null

  // 2. Need a real model to call — without one there is nothing valid to invoke
  if (!model) return null
  const onlineName = model.includes('/') ? model.slice(0, model.indexOf('/')) : model
  const statuses = providerRegistry.getStatuses()
  if (!statuses.find((s) => s.name === onlineName)?.online) return null
  const provider = providerRegistry.get(onlineName)
  if (!provider) return null

  // 3. Send to provider — collect full response
  let raw = ''
  try {
    for await (const msg of provider.execute(
      {
        name: 'critic',
        type: 'invoke-model',
        model,
        system: SYSTEM_PROMPT,
        prompt: diff
      } as Parameters<typeof provider.execute>[0],
      {
        taskTitle: 'Generate mastery challenge',
        taskDescription: '',
        runId,
        worktreePath: projectPath,
        portEnv: {}
      }
    )) {
      if (msg.type === 'token') raw += msg.content
    }
  } catch {
    return null
  }

  // 4. Parse JSON
  let parsed: GeneratedChallenge
  try {
    // Strip markdown code fences if present
    const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim()
    parsed = JSON.parse(cleaned) as GeneratedChallenge
    if (!parsed.title || !parsed.challengeType || !parsed.skeletonCode) return null
  } catch {
    return null
  }

  // 5. Write to global DB
  const id = crypto.randomUUID()
  const now = Date.now()
  globalDb
    .prepare(
      `INSERT INTO mastery_challenges
         (id, run_id, project_id, challenge_type, title, context_snippet, skeleton_code,
          acceptance_test, xp_reward, completed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(
      id,
      runId,
      projectId,
      parsed.challengeType,
      parsed.title,
      parsed.contextSnippet ?? '',
      parsed.skeletonCode,
      parsed.acceptanceTest ?? null,
      parsed.xpReward ?? 100,
      now
    )

  return id
}

// ---------------------------------------------------------------------------
// Lookup / mutate
// ---------------------------------------------------------------------------

export function getChallengeForRun(
  globalDb: Database.Database,
  runId: string
): MasteryChallenge | null {
  const row = globalDb
    .prepare('SELECT * FROM mastery_challenges WHERE run_id = ?')
    .get(runId) as MasteryChallengeRow | undefined
  return row != null ? rowToChallenge(row) : null
}

export function getChallengeById(
  globalDb: Database.Database,
  challengeId: string
): MasteryChallenge | null {
  const row = globalDb
    .prepare('SELECT * FROM mastery_challenges WHERE id = ?')
    .get(challengeId) as MasteryChallengeRow | undefined
  return row != null ? rowToChallenge(row) : null
}

export function dismissChallenge(globalDb: Database.Database, challengeId: string): void {
  globalDb
    .prepare('UPDATE mastery_challenges SET dismissed_at = ? WHERE id = ?')
    .run(Date.now(), challengeId)
}

export function listChallenges(globalDb: Database.Database): MasteryChallenge[] {
  const rows = globalDb
    .prepare('SELECT * FROM mastery_challenges ORDER BY created_at DESC')
    .all() as MasteryChallengeRow[]
  return rows.map(rowToChallenge)
}

// ---------------------------------------------------------------------------
// Solution submission + XP
// ---------------------------------------------------------------------------

export interface SolutionResult {
  passed: boolean
  feedback: string
}

export function submitSolution(
  globalDb: Database.Database,
  challengeId: string,
  userCode: string
): SolutionResult {
  const row = globalDb
    .prepare('SELECT acceptance_test, xp_reward FROM mastery_challenges WHERE id = ?')
    .get(challengeId) as { acceptance_test: string | null; xp_reward: number } | undefined

  if (!row) return { passed: false, feedback: 'Challenge not found' }

  if (!row.acceptance_test) {
    // No acceptance test — always passes
    recordXp(globalDb, challengeId, row.xp_reward)
    return { passed: true, feedback: 'No test — solution accepted' }
  }

  // Run acceptance test in a sandboxed context; userCode is available as a variable
  try {
    const sandbox: Record<string, unknown> = { userCode, console }
    vm.runInNewContext(row.acceptance_test, sandbox, { timeout: 5000 })
    recordXp(globalDb, challengeId, row.xp_reward)
    return { passed: true, feedback: 'All checks passed' }
  } catch (err) {
    return { passed: false, feedback: (err as Error).message ?? 'Test failed' }
  }
}

function recordXp(globalDb: Database.Database, challengeId: string, xpReward: number): void {
  // Mark challenge completed
  globalDb
    .prepare('UPDATE mastery_challenges SET completed = 1 WHERE id = ? AND completed = 0')
    .run(challengeId)

  // Check if already recorded (idempotent)
  const existing = globalDb
    .prepare('SELECT id FROM mastery_xp WHERE challenge_id = ?')
    .get(challengeId)
  if (existing) return

  const challengeRow = globalDb
    .prepare('SELECT project_id FROM mastery_challenges WHERE id = ?')
    .get(challengeId) as { project_id: string } | undefined

  globalDb
    .prepare(
      'INSERT INTO mastery_xp (id, challenge_id, project_id, xp_earned, completed_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(
      crypto.randomUUID(),
      challengeId,
      challengeRow?.project_id ?? '',
      xpReward,
      Date.now()
    )
}

export function getTotalXp(globalDb: Database.Database): number {
  const row = globalDb
    .prepare('SELECT SUM(xp_earned) as total FROM mastery_xp')
    .get() as { total: number | null }
  return row.total ?? 0
}

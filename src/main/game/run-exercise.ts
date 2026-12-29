import type Database from 'better-sqlite3'
import type { ExerciseResult, RunExercise } from '../../shared/ipc-types'
import { runDiff } from '../output/run-diff'
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import { openProjectDb, runCheckInWorktree } from '../worktree/check-runner'

// Optional exercises about the code that a run changed. One is written only
// when the person asks for it, and nothing waits for it.
//
// The tables are called mastery_*, from the time these were "mastery challenges".

interface ExerciseRow {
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
  created_at: number
}

function rowToExercise(row: ExerciseRow): RunExercise {
  return {
    id: row.id,
    runId: row.run_id,
    projectId: row.project_id,
    title: row.title,
    change: row.context_snippet,
    startingCode: row.skeleton_code,
    hasCheck: row.acceptance_test != null,
    xp: row.xp_reward,
    completed: row.completed === 1,
    createdAt: row.created_at
  }
}

const XP = 100
/** Enough for most changes, and still small enough for a model on this computer. */
const MAX_DIFF_CHARS = 20_000
/** Code with an endless loop would never answer. */
const CHECK_TIMEOUT_MS = 30_000

const INSTRUCTIONS = `You are a coding instructor. You get a git diff that was just made in the student's project.
Write one small hands-on exercise that teaches the most useful idea in it. Use the language of the change.
Answer with JSON only, no prose:
{
  "type": "implement" | "refactor" | "extend",
  "title": string (what to do, under 80 characters),
  "change": string (the part of the changed code that matters, at most 20 lines),
  "startingCode": string (what the student starts with: comments that say what to do, and the parts they fill in),
  "solution": string (startingCode, completed),
  "check": string | null (null unless the language is JavaScript)
}
"check" is a Node.js script. The student's code is in ./exercise.cjs beside it: require it, so startingCode must use
module.exports. Throw an Error that says what is wrong. Use nothing from the project and no packages.`

interface Draft {
  type: string
  title: string
  change: string
  startingCode: string
  solution: string | null
  check: string | null
}

function parseDraft(answer: string): Draft {
  const text = (value: unknown): string => (typeof value === 'string' ? value : '')
  let raw: Record<string, unknown>
  try {
    // Models put text or a code fence around it, whatever they were told
    raw = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as Record<string, unknown>
  } catch {
    throw new Error('The model did not answer with an exercise. Try again, or choose another model in the pipeline.')
  }
  const draft: Draft = {
    type: ['implement', 'refactor', 'extend'].includes(text(raw.type)) ? text(raw.type) : 'implement',
    title: text(raw.title).trim(),
    change: text(raw.change),
    startingCode: text(raw.startingCode),
    solution: text(raw.solution) || null,
    check: text(raw.check) || null
  }
  if (draft.title === '' || draft.startingCode === '') {
    throw new Error('The model answered with half an exercise. Try again, or choose another model in the pipeline.')
  }
  return draft
}

async function askModel(model: string, diff: string, projectPath: string): Promise<string> {
  const name = model.split('/', 1)[0]
  const provider = providerRegistry.get(name)
  if (provider == null) throw new Error(`${missingProviderMessage(name)}.`)
  if ((await provider.ping?.()) === false) {
    throw new Error(`${model} is not available. Check it under Settings.`)
  }
  let answer = ''
  for await (const message of provider.execute(
    { type: 'invoke-model', name: 'write-exercise', model, system_prompt: INSTRUCTIONS },
    { taskTitle: 'Write an exercise about this change', taskDescription: diff, runId: 'write-exercise', worktreePath: projectPath, portEnv: {} }
  )) {
    if (message.type === 'token') answer += message.content
  }
  return answer
}

interface Project {
  id: string
  path: string
}

// The check's own words are enough. A mistake in the code needs the line it is on.
const SAY_ONLY_WHAT_IS_WRONG = `process.on('uncaughtException', (error) => {
  const inTheCode = ['SyntaxError', 'TypeError', 'ReferenceError', 'RangeError'].includes(error?.name)
  console.error(inTheCode ? error.stack : (error?.message ?? error))
  process.exit(1)
})`

function runCheck(project: Project, check: string, code: string): Promise<{ passed: boolean; output: string }> {
  return runCheckInWorktree(
    openProjectDb(project.path),
    project.id,
    project.path,
    'node exercise-check.cjs',
    [
      { path: 'exercise.cjs', content: code },
      // Checks from before the code had a file of its own read `userCode`
      { path: 'exercise-check.cjs', content: `${SAY_ONLY_WHAT_IS_WRONG}\nconst userCode = ${JSON.stringify(code)};\n${check}\n` }
    ],
    { timeoutMs: CHECK_TIMEOUT_MS }
  )
}

/** Whether a check accepts the solution and nothing less. A model's check is often wrong, and then teaches the wrong thing. */
async function isSound(project: Project, { check, solution, startingCode }: Draft): Promise<boolean> {
  if (check == null || solution == null) return false
  const tried = await Promise.all([runCheck(project, check, solution), runCheck(project, check, startingCode)])
  return tried[0].passed && !tried[1].passed
}

export function getExerciseForRun(globalDb: Database.Database, runId: string): RunExercise | null {
  const row = globalDb.prepare('SELECT * FROM mastery_challenges WHERE run_id = ? ORDER BY created_at LIMIT 1').get(runId) as
    | ExerciseRow
    | undefined
  return row != null ? rowToExercise(row) : null
}

async function writeExercise(globalDb: Database.Database, project: Project, runId: string, model: string | null): Promise<RunExercise> {
  const diff = await runDiff(openProjectDb(project.path), project.path, runId)
  if (diff === '') throw new Error('This run changed no text that an exercise could be about.')
  if (model == null) throw new Error('No pipeline in this project has a model, and an exercise needs one to write it.')

  const answer = await askModel(model, diff.slice(0, MAX_DIFF_CHARS), project.path)
  const draft = parseDraft(answer)
  const check = (await isSound(project, draft)) ? draft.check : null
  globalDb
    .prepare(
      `INSERT INTO mastery_challenges
         (id, run_id, project_id, challenge_type, title, context_snippet, skeleton_code, acceptance_test, xp_reward, completed, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .run(crypto.randomUUID(), runId, project.id, draft.type, draft.title, draft.change, draft.startingCode, check, XP, Date.now())
  const exercise = getExerciseForRun(globalDb, runId)
  if (exercise == null) throw new Error('The exercise could not be saved.')
  return exercise
}

const beingWritten = new Map<string, Promise<RunExercise>>()

/** The exercise of a run. It is written the first time, and stays the same after that. */
export function openExercise(globalDb: Database.Database, project: Project, runId: string, model: string | null): Promise<RunExercise> {
  const existing = getExerciseForRun(globalDb, runId)
  if (existing != null) return Promise.resolve(existing)
  // Leaving the page and coming back must not ask the model twice
  let writing = beingWritten.get(runId)
  if (writing == null) {
    writing = writeExercise(globalDb, project, runId, model).finally(() => beingWritten.delete(runId))
    beingWritten.set(runId, writing)
  }
  return writing
}

export function listExercises(globalDb: Database.Database): RunExercise[] {
  const rows = globalDb.prepare('SELECT * FROM mastery_challenges ORDER BY created_at DESC').all() as ExerciseRow[]
  return rows.map(rowToExercise)
}

/** Checks the person's code, and marks the exercise done when it passes. One without a check is done when they say so. */
export async function submitExercise(globalDb: Database.Database, exerciseId: string, code: string): Promise<ExerciseResult> {
  const row = globalDb.prepare('SELECT * FROM mastery_challenges WHERE id = ?').get(exerciseId) as ExerciseRow | undefined
  if (row == null) throw new Error('This exercise is no longer there.')

  if (row.acceptance_test != null) {
    const project = globalDb.prepare('SELECT id, path FROM projects WHERE id = ?').get(row.project_id) as Project | undefined
    if (project == null) throw new Error('The project of this exercise is no longer in Shopfloor.')
    const { passed, output } = await runCheck(project, row.acceptance_test, code)
    if (!passed) return { passed, output: output.trim() }
  }
  globalDb.transaction(() => {
    globalDb.prepare('UPDATE mastery_challenges SET completed = 1 WHERE id = ?').run(row.id)
    if (globalDb.prepare('SELECT 1 FROM mastery_xp WHERE challenge_id = ?').get(row.id) != null) return
    globalDb
      .prepare('INSERT INTO mastery_xp (id, challenge_id, project_id, xp_earned, completed_at) VALUES (?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), row.id, row.project_id, row.xp_reward, Date.now())
  })()
  return { passed: true, output: '' }
}

export function getTotalXp(globalDb: Database.Database): number {
  const row = globalDb.prepare('SELECT SUM(xp_earned) as total FROM mastery_xp').get() as { total: number | null }
  return row.total ?? 0
}

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defined } from '@shared/testing/defined'
import type { IpcMainInvokeEvent } from 'electron'
import type Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type {
  LearnerCourseSummary,
  PlayerSidebar,
  LessonBlock,
  CodeTaskStageSummary,
  CodeTaskCheckRunResult
} from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M6-15 — the milestone's own integration smoke test (per the ticket's QA
// notes: "doubles as the milestone's own integration smoke test"). Walks the
// FULL learner path through the primary starter course end to end, through
// the real `ipcMain.handle` entry points a learner's UI actually calls —
// never the underlying service functions directly — asserting no dead end
// and no unreachable lesson anywhere along the way:
//
//   view a text lesson (L1) -> L2 -> complete a REAL 2-stage code task via a
//   real disposable worktree run (L3) -> hit the branch point and make an
//   explicit track choice (L4a/L4b) -> complete the OR-join lesson (L5) and
//   the parallel required lesson (L5c) -> confirm the optional lesson (L6)
//   is reachable but never blocks anything -> complete the AND-join capstone
//   (L7) once both its prerequisites are done.
//
// Mocking strategy, same convention as `code-task-execution-service.test.ts`:
// only `child_process.execFile` (createWorktree's real `git` calls) is
// mocked — `spawn` stays real, so the code task's `run_command` genuinely
// executes under real Node inside a real disposable worktree, the exact
// thing spec AC #4/#5 require.
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
const registeredHandlers = new Map<string, Handler>()

const mockExecFile = vi.fn((...args: unknown[]) => {
  const callback = args[args.length - 1] as (err: null, out: { stdout: string; stderr: string }) => void
  callback(null, { stdout: '', stderr: '' })
})
vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return { ...actual, execFile: (...args: unknown[]) => mockExecFile(...args) }
})

const userDataDir = mkdtempSync(join(tmpdir(), 'shopfloor-m6-integration-'))

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => userDataDir),
    getVersion: vi.fn(() => '0.1.0')
  },
  dialog: { showOpenDialog: vi.fn() },
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      registeredHandlers.set(channel, handler)
    })
  }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn()
  }
}))

vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn(() => undefined),
    getStatuses: vi.fn(() => []),
    pingAll: vi.fn(async () => []),
    startPolling: vi.fn()
  }
}))

const fakeEvent = {} as IpcMainInvokeEvent

async function invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler(fakeEvent, ...args) as Promise<T>
}

let globalDb: Database.Database | null = null
const projectDbCache = new Map<string, Database.Database>()

beforeEach(async () => {
  registeredHandlers.clear()
  projectDbCache.clear()
  const { getDatabase } = await import('../db/database')
  globalDb = getDatabase(':memory:', 'global')
  const { seedStarterCourses } = await import('../courses/starter-courses')
  seedStarterCourses(globalDb, join(userDataDir, 'course-authoring', 'code-task-stages'))
  const { registerHandlers } = await import('../ipc/handlers')
  // Sandbox-mode code tasks execute against a disposable, course-owned
  // PROJECT (per-project `state.db`, PROJECT-flavor migrations — distinct
  // from the GLOBAL course/lesson tables) — same real
  // `getProjectDb`-per-path convention `code-task-execution-service.test.ts`
  // already uses, rather than the default single-DB fallback (which would
  // be missing every project-tier table, e.g. `dev_server_sessions`).
  registerHandlers(globalDb, (projectPath: string) => {
    if (!projectDbCache.has(projectPath)) {
      projectDbCache.set(projectPath, getDatabase(join(projectPath, '.shopfloor', 'state.db'), 'project'))
    }
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return projectDbCache.get(projectPath)!
  })
}, 20000)

afterEach(() => {
  globalDb?.close()
  globalDb = null
})

// Best-effort temp-dir cleanup, registered once per module load.
process.on('exit', () => {
  try {
    rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5 })
  } catch {
    /* best-effort */
  }
})

describe('Milestone 6 — full learner path through the primary starter course', () => {
  it('walks every structural item end to end with no dead end and no unreachable lesson', async () => {
    const courses = await invoke<LearnerCourseSummary[]>('courses:list')
    const course = courses.find((c) => c.id === 'starter-course-loops-and-tracks')
    expect(course).toBeDefined()
    const courseId = defined(course).id

    // --- L1: a text lesson, viewed and marked complete ---------------------
    let sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    expect(sidebar.lessons[0]).toMatchObject({ id: 'sc-primary-l1-welcome', status: 'current' })

    const l1Blocks = await invoke<LessonBlock[]>('lesson-content:list-blocks', { lessonId: 'sc-primary-l1-welcome' })
    expect(l1Blocks[0]?.kind).toBe('text')
    expect(l1Blocks[0]?.textBody).toBeTruthy()

    await invoke('courses:complete-lesson', { courseId, lessonId: 'sc-primary-l1-welcome' })
    await invoke('courses:complete-lesson', { courseId, lessonId: 'sc-primary-l2-variables' })

    // --- L3: a real 2-stage code task, each stage an explicit submit over a
    // real disposable worktree run ------------------------------------------
    sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    expect(sidebar.lessons.find((l) => l.id === 'sc-primary-l3-count-items')?.status).toBe('current')

    const stages = await invoke<CodeTaskStageSummary[]>('code-task:list-stages', { lessonId: 'sc-primary-l3-count-items' })
    expect(stages.length).toBeGreaterThanOrEqual(2)

    // The starting files alone don't pass.
    const untouched = await invoke<CodeTaskCheckRunResult>('code-task:submit-stage', { stageId: stages[0].id })
    expect(untouched.passed).toBe(false)

    const solutions = [
      { path: 'count.js', content: 'exports.countItems = (items) => items.length' },
      { path: 'matching.js', content: 'exports.countMatching = (items, value) => items.filter((i) => i === value).length' }
    ]
    for (const [i, stage] of [stages[0], stages[1]].entries()) {
      const result = await invoke<CodeTaskCheckRunResult>('code-task:submit-stage', {
        stageId: stage.id,
        learnerFiles: [solutions[i]]
      })
      expect(result.passed).toBe(true) // real `spawn`, real worktree, real exit code
    }

    // The player calls this once every stage has passed.
    await invoke('courses:complete-lesson', { courseId, lessonId: 'sc-primary-l3-count-items' })

    // --- Branch point: an explicit track choice, never silently assigned ---
    sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    expect(sidebar.trackChoice).not.toBeNull()
    expect(sidebar.trackChoice?.tracks.map((t) => t.name).sort()).toEqual(['Beginner', 'Fast-track'])
    // Both branches are reachable before the choice is made.
    expect(sidebar.lessons.map((l) => l.id)).toEqual(
      expect.arrayContaining(['sc-primary-l4a-beginner', 'sc-primary-l4b-fast'])
    )

    await invoke('courses:choose-track', { courseId, trackName: 'Beginner' })

    sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    expect(sidebar.trackChoice).toBeNull()
    expect(sidebar.lessons.map((l) => l.id)).toContain('sc-primary-l4a-beginner')
    expect(sidebar.lessons.map((l) => l.id)).not.toContain('sc-primary-l4b-fast')

    await invoke('courses:complete-lesson', { courseId, lessonId: 'sc-primary-l4a-beginner' })

    // --- The parallel required lesson (not track-specific) is independently
    // reachable regardless of the track choice -------------------------------
    sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    expect(sidebar.lessons.find((l) => l.id === 'sc-primary-l5c-review')?.status).not.toBe('locked')
    await invoke('courses:complete-lesson', { courseId, lessonId: 'sc-primary-l5c-review' })

    // --- OR-join checkpoint: unlocked by completing JUST the chosen track's
    // lesson (not requiring the un-chosen Fast-track lesson too) -------------
    sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    expect(sidebar.lessons.find((l) => l.id === 'sc-primary-l5-checkpoint')?.status).not.toBe('locked')
    await invoke('courses:complete-lesson', { courseId, lessonId: 'sc-primary-l5-checkpoint' })

    // --- Optional lesson is reachable but never blocks the capstone --------
    sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    const bonus = sidebar.lessons.find((l) => l.id === 'sc-primary-l6-bonus')
    expect(bonus?.status).not.toBe('locked') // reachable
    // Deliberately NOT completed — proves it doesn't gate the capstone below.

    // --- AND-join capstone: unlocked only once BOTH L5 and L5c are done ----
    expect(sidebar.lessons.find((l) => l.id === 'sc-primary-l7-capstone')?.status).not.toBe('locked')
    await invoke('courses:complete-lesson', { courseId, lessonId: 'sc-primary-l7-capstone' })

    // --- No dead end anywhere: nothing required remains locked -------------
    sidebar = await invoke<PlayerSidebar>('courses:get-sidebar', { courseId })
    const lockedRequired = sidebar.lessons.filter((l) => l.status === 'locked')
    expect(lockedRequired).toEqual([])
  }, 30000)

  it('the second starter course exercises real-project mode (spec AC #12\'s other environment)', async () => {
    const courses = await invoke<LearnerCourseSummary[]>('courses:list')
    const realProjectCourse = courses.find((c) => c.id === 'starter-course-real-project-refactor')
    expect(realProjectCourse).toBeDefined()

    const summary = await invoke<{ sandboxMode: string }>('courses:get', { courseId: defined(realProjectCourse).id })
    expect(summary?.sandboxMode).toBe('real-project')
  })
})

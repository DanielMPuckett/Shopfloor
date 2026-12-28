import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defined } from '@shared/testing/defined'
import type { IpcMainInvokeEvent } from 'electron'
import type Database from 'better-sqlite3'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { getDatabase } from '../db/database'
import type {
  CourseExportResult,
  CourseImportResult,
  LessonGraph,
  LessonGraphNode,
  TutorFileWriteCheckResult,
  LessonBlock,
  GenerateLessonContentResult,
  GradeOpenEndedQuizResponseResult,
  LearnerCourseSummary,
  PlayerSidebar
} from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// IPC-level reachability test for the courses handlers (M6-04/M6-05/M6-07) —
// per house convention, at least one test per ticket should exercise the
// real entry point (here: `ipcMain.handle`) rather than only the underlying
// service function, so a missing/misnamed channel registration would be
// caught. Same harness pattern as library-handlers.test.ts.
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

const registeredHandlers = new Map<string, Handler>()

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/test-shopfloor'),
    getVersion: vi.fn(() => '0.1.0')
  },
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

// Same hermeticity fix as library-handlers.test.ts — avoids a real polling
// timer racing this file's fast, synchronous/in-memory teardown.
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn(() => undefined),
    getStatuses: vi.fn(() => []),
    pingAll: vi.fn(async () => []),
    startPolling: vi.fn()
  }
}))

import { providerRegistry } from '../providers/registry'

const fakeEvent = {} as IpcMainInvokeEvent

async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler(fakeEvent, ...args)
}

let globalDb: Database.Database | null = null

beforeEach(async () => {
  registeredHandlers.clear()
  globalDb = getDatabase(':memory:', 'global')
  const { registerHandlers } = await import('../ipc/handlers')
  registerHandlers(globalDb)
})

afterEach(() => {
  globalDb?.close()
  globalDb = null
})

function seedCourse(): { courseId: string; lessonId: string } {
  const now = Date.now()
  const courseId = crypto.randomUUID()
  const lessonId = crypto.randomUUID()
  defined(globalDb)
    .prepare(
      `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, created_at, updated_at)
       VALUES (?, 'Course', NULL, 'v1', 'sandbox', ?, ?)`
    )
    .run(courseId, now, now)
  defined(globalDb)
    .prepare(`INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'Lesson', ?, ?)`)
    .run(lessonId, courseId, now, now)
  return { courseId, lessonId }
}

describe('courses:export / courses:import — reachable over IPC and round-trip', () => {
  it('exports a course bundle to disk and re-imports it through the real channels', async () => {
    const { courseId } = seedCourse()
    const dir = mkdtempSync(join(tmpdir(), 'shopfloor-courses-ipc-'))
    const filePath = join(dir, 'course.json')

    const exportResult = (await invoke('courses:export', { courseId, filePath })) as CourseExportResult
    expect(exportResult.versionStamp).toBeTruthy()

    // Re-importing into the same database the course was exported from is a
    // reconciliation against itself: the one lesson is already present, so
    // it's kept (updated in place), not counted as added.
    const importResult = (await invoke('courses:import', { filePath })) as CourseImportResult
    expect(importResult.courseId).toBe(courseId)
    expect(importResult.reconciliation).toEqual({ droppedLessonTitles: [], addedLessonCount: 0 })
  })

  it('rejects a missing courseId before ever touching the filesystem', async () => {
    await expect(invoke('courses:export', { courseId: '', filePath: '/tmp/x.json' })).rejects.toThrow()
  })
})

describe('courses:get-graph / courses:save-graph — reachable over IPC', () => {
  it('saves a node via the real channel and reads it back', async () => {
    const { courseId } = seedCourse()
    const node: LessonGraphNode = {
      id: crypto.randomUUID(),
      title: 'New lesson',
      optional: true,
      trackName: 'Beginner',
      trackColor: '#5aa9e6',
      completionKind: 'code-task',
      joinType: 'or',
      tutorRulesRef: null,
      layoutX: 100,
      layoutY: 50
    }

    await invoke('courses:save-graph', { courseId, nodes: [node], edges: [] })
    const graph = (await invoke('courses:get-graph', { courseId })) as LessonGraph

    const saved = graph.nodes.find((n) => n.id === node.id)
    expect(saved?.optional).toBe(true)
    expect(saved?.joinType).toBe('or')
  })
})

describe('tutor-rules:check-file-write — reachable over IPC, no bypass', () => {
  it('refuses a write to a graded file even with no rules configured', async () => {
    const { lessonId } = seedCourse()
    const now = Date.now()
    defined(globalDb)
      .prepare(
        `INSERT INTO code_task_stages (id, lesson_id, stage_order, test_path, run_command, created_at, updated_at)
         VALUES (?, ?, 0, 'tests/solution.test.ts', '', ?, ?)`
      )
      .run(crypto.randomUUID(), lessonId, now, now)

    const result = (await invoke('tutor-rules:check-file-write', {
      lessonId,
      filePath: 'tests/solution.test.ts'
    })) as TutorFileWriteCheckResult

    expect(result.allowed).toBe(false)
  })
})

describe('lesson-content:save-blocks / lesson-content:list-blocks — reachable over IPC', () => {
  it('saves and reads back a lesson\'s blocks through the real channels', async () => {
    const { lessonId } = seedCourse()

    await invoke('lesson-content:save-blocks', {
      lessonId,
      blocks: [{ kind: 'text', textBody: 'Hello' }]
    })
    const blocks = (await invoke('lesson-content:list-blocks', { lessonId })) as LessonBlock[]

    expect(blocks).toHaveLength(1)
    expect(blocks[0].textBody).toBe('Hello')
  })
})

describe('lesson-content:generate-from-description — reachable over IPC (M6-12)', () => {
  it('never auto-saves a generated draft — list-blocks is unaffected until an explicit save', async () => {
    const { lessonId } = seedCourse()
    // No provider is configured in this test's mocked registry (see the
    // module-level `providerRegistry` mock above), so generation resolves
    // `ok: false` rather than throwing — exercising exactly the
    // failure-doesn't-block-the-editor path this ticket's AC cares about.
    const result = (await invoke('lesson-content:generate-from-description', {
      description: 'Variables and loops'
    })) as GenerateLessonContentResult

    expect(result.ok).toBe(false)
    expect(result.message).toBeTypeOf('string')

    // Nothing was persisted by generation itself — the lesson's blocks are
    // still exactly what they were before (empty), proving the generator
    // has no side effect on storage of its own.
    const blocksAfterFailedGenerate = (await invoke('lesson-content:list-blocks', { lessonId })) as LessonBlock[]
    expect(blocksAfterFailedGenerate).toHaveLength(0)

    // The editor is never left in a blocked/dead-end state after a failed
    // generation — a normal manual save still works through the same
    // real channel.
    await invoke('lesson-content:save-blocks', { lessonId, blocks: [{ kind: 'text', textBody: 'Hand-authored' }] })
    const blocksAfterManualSave = (await invoke('lesson-content:list-blocks', { lessonId })) as LessonBlock[]
    expect(blocksAfterManualSave).toHaveLength(1)
    expect(blocksAfterManualSave[0].textBody).toBe('Hand-authored')
  })
})

describe('lesson-content:grade-open-ended — reachable over IPC (M6-13)', () => {
  it('grades an open-ended quiz response by calling gradeRun through the provider registry', async () => {
    const { lessonId } = seedCourse()
    await invoke('lesson-content:save-blocks', {
      lessonId,
      blocks: [
        {
          kind: 'quiz',
          questions: [{ questionType: 'open-ended', prompt: 'Explain loops', expectedAnswer: 'Repeats a block of code' }]
        }
      ]
    })
    const blocks = (await invoke('lesson-content:list-blocks', { lessonId })) as LessonBlock[]
    const questionId = defined(blocks[0].questions)[0].id

    const executeSpy = vi.fn(async function* () {
      yield {
        type: 'token' as const,
        content: JSON.stringify([{ dimension: 'correctness', grade: 'A', rationale: 'Correct' }]),
        timestamp: Date.now()
      }
    })
    vi.mocked(providerRegistry.get).mockReturnValueOnce({ name: 'anthropic', execute: executeSpy })

    const result = (await invoke('lesson-content:grade-open-ended', {
      questionId,
      learnerResponse: 'A loop repeats code',
      model: 'anthropic/claude-sonnet-5-5'
    })) as GradeOpenEndedQuizResponseResult

    expect(result.ok).toBe(true)
    expect(result.grade).toEqual({ dimension: 'correctness', grade: 'A', rationale: 'Correct' })
    // Confirms the actual call path went through `gradeRun`'s own
    // invoke-model call, not a reimplemented/parallel grading path.
    expect(executeSpy).toHaveBeenCalledTimes(1)
    const [step] = (executeSpy as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]
    expect(step).toMatchObject({ type: 'invoke-model', name: 'grading' })
  })

  it('resolves ok:false rather than throwing for an unknown question', async () => {
    const result = (await invoke('lesson-content:grade-open-ended', {
      questionId: 'does-not-exist',
      learnerResponse: 'anything'
    })) as GradeOpenEndedQuizResponseResult

    expect(result.ok).toBe(false)
    expect(result.message).toBeTypeOf('string')
  })
})

describe('courses:list / courses:get-sidebar / courses:choose-track / courses:complete-lesson — reachable over IPC (M6-14)', () => {
  it('lists a seeded course with its progress and reads back its flattened sidebar', async () => {
    const { courseId, lessonId } = seedCourse()

    const list = (await invoke('courses:list')) as LearnerCourseSummary[]
    const entry = list.find((c) => c.id === courseId)
    expect(entry).toMatchObject({ totalLessons: 1, completedLessons: 0, source: 'imported' })

    const sidebarBefore = (await invoke('courses:get-sidebar', { courseId })) as PlayerSidebar
    expect(sidebarBefore.lessons.map((l) => l.id)).toEqual([lessonId])
    expect(sidebarBefore.lessons[0].status).toBe('current')

    await invoke('courses:complete-lesson', { courseId, lessonId })

    const sidebarAfter = (await invoke('courses:get-sidebar', { courseId })) as PlayerSidebar
    expect(sidebarAfter.lessons[0].status).toBe('done')
    expect(sidebarAfter.courseComplete).toBe(true)

    const listAfter = (await invoke('courses:list')) as LearnerCourseSummary[]
    expect(listAfter.find((c) => c.id === courseId)?.completedLessons).toBe(1)
  })

  it('an explicit track choice is required before the sidebar commits to one track', async () => {
    const courseId = crypto.randomUUID()
    const now = Date.now()
    defined(globalDb)
      .prepare(
        `INSERT INTO courses (id, title, description, version_stamp, sandbox_mode, created_at, updated_at)
         VALUES (?, 'Branching course', NULL, 'v1', 'sandbox', ?, ?)`
      )
      .run(courseId, now, now)
    const hubId = crypto.randomUUID()
    const beginnerId = crypto.randomUUID()
    const fastId = crypto.randomUUID()
    defined(globalDb)
      .prepare(`INSERT INTO lessons (id, course_id, title, created_at, updated_at) VALUES (?, ?, 'Hub', ?, ?)`)
      .run(hubId, courseId, now, now)
    defined(globalDb)
      .prepare(
        `INSERT INTO lessons (id, course_id, title, track_name, track_color, created_at, updated_at)
         VALUES (?, ?, 'Beginner lesson', 'Beginner', '#5aa9e6', ?, ?)`
      )
      .run(beginnerId, courseId, now, now)
    defined(globalDb)
      .prepare(
        `INSERT INTO lessons (id, course_id, title, track_name, track_color, created_at, updated_at)
         VALUES (?, ?, 'Fast lesson', 'Fast-track', '#e4572e', ?, ?)`
      )
      .run(fastId, courseId, now, now)
    defined(globalDb)
      .prepare(`INSERT INTO lesson_unlock_edges (id, from_lesson_id, to_lesson_id, created_at) VALUES (?, ?, ?, ?)`)
      .run(crypto.randomUUID(), hubId, beginnerId, now)
    defined(globalDb)
      .prepare(`INSERT INTO lesson_unlock_edges (id, from_lesson_id, to_lesson_id, created_at) VALUES (?, ?, ?, ?)`)
      .run(crypto.randomUUID(), hubId, fastId, now)

    await invoke('courses:complete-lesson', { courseId, lessonId: hubId })

    const sidebar = (await invoke('courses:get-sidebar', { courseId })) as PlayerSidebar
    expect(sidebar.trackChoice).not.toBeNull()
    expect(sidebar.lessons.map((l) => l.id)).toEqual(expect.arrayContaining([beginnerId, fastId]))

    await invoke('courses:choose-track', { courseId, trackName: 'Beginner' })
    const afterChoice = (await invoke('courses:get-sidebar', { courseId })) as PlayerSidebar
    expect(afterChoice.trackChoice).toBeNull()
    expect(afterChoice.lessons.map((l) => l.id)).toContain(beginnerId)
    expect(afterChoice.lessons.map((l) => l.id)).not.toContain(fastId)
  })
})

describe('courses:get-enrollment / courses:set-real-project — reachable over IPC (M6-14)', () => {
  it('resolves null until a real project is linked, then reports it back', async () => {
    const { courseId } = seedCourse()
    const before = (await invoke('courses:get-enrollment', { courseId })) as { realProjectId: string | null }
    expect(before.realProjectId).toBeNull()

    const now = Date.now()
    const projectId = crypto.randomUUID()
    defined(globalDb)
      .prepare(`INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, 'P', '/p', ?, ?)`)
      .run(projectId, now, now)

    await invoke('courses:set-real-project', { courseId, projectId })
    const after = (await invoke('courses:get-enrollment', { courseId })) as { realProjectId: string | null }
    expect(after.realProjectId).toBe(projectId)
  })
})

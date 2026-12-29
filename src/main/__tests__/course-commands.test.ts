import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '../db/database'
import { listStages, saveStages } from '../courses/code-task-authoring-service'
import { ensureEnrollment, gradeStage } from '../courses/code-task-execution-service'
import { copyCourse } from '../courses/course-authoring-service'
import { importCourseBundle, type CourseBundle } from '../courses/course-bundle-service'
import { allowCommands, listCommandsToAllow } from '../courses/course-commands'
import { getLessonGraph } from '../courses/lesson-graph-service'
import { seedStarterCourses } from '../courses/starter-courses'

let dir: string
let db: Database.Database
let projectDbs: Map<string, Database.Database>

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-course-commands-'))
  db = getDatabase(':memory:', 'global')
  projectDbs = new Map()
})
afterEach(() => {
  db.close()
  for (const projectDb of projectDbs.values()) projectDb.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

const ran = (): string => join(dir, 'ran.txt')
/** Leaves a file behind, so that a test sees whether it ran. */
const leaveFile = (): string => `node -e "require('fs').writeFileSync(process.argv[1], '')" "${ran()}"`

function bundle(commands: string[], course: Partial<CourseBundle['course']> = {}): CourseBundle {
  return {
    formatVersion: 1,
    versionStamp: 'v1',
    course: { id: 'packet', title: 'Packet', description: null, sandboxMode: 'sandbox', ...course },
    defaultTutorRules: null,
    lessons: commands.map((runCommand, i) => ({
      id: `lesson-${i}`,
      title: `Lesson ${i}`,
      body: null,
      optional: false,
      trackName: null,
      trackColor: null,
      completionKind: 'code-task',
      joinType: 'and',
      tutorRules: null,
      layoutX: null,
      layoutY: null,
      stages: [{ id: `stage-${i}`, stageOrder: 0, startingFilesRef: null, testPath: '', runCommand, dryRunStatus: 'passed', hints: [] }],
      blocks: []
    })),
    edges: []
  }
}

function grade(stageId: string, mode: 'dry-run' | 'submit' = 'submit'): ReturnType<typeof gradeStage> {
  return gradeStage(db, stageId, {
    mode,
    enrollmentId: ensureEnrollment(db, 'packet'),
    sandboxRootDir: join(dir, 'sandboxes'),
    getProjectDb: (path) => {
      const open = projectDbs.get(path) ?? getDatabase(join(path, '.shopfloor', 'state.db'), 'project')
      projectDbs.set(path, open)
      return open
    }
  })
}

const waiting = (courseId = 'packet'): string[] => listCommandsToAllow(db, courseId).map((c) => c.command)
const allowAll = (courseId = 'packet'): void => allowCommands(db, courseId, listCommandsToAllow(db, courseId))

describe('the commands of an imported course', () => {
  it('are all listed, and none runs until the person agrees', async () => {
    importCourseBundle(db, bundle([leaveFile(), 'npm test']))
    expect(listCommandsToAllow(db, 'packet')).toEqual([
      { stageId: 'stage-0', lessonTitle: 'Lesson 0', command: leaveFile() },
      { stageId: 'stage-1', lessonTitle: 'Lesson 1', command: 'npm test' }
    ])
    await expect(grade('stage-0')).rejects.toThrow(/allow its commands/)
    await expect(grade('stage-0', 'dry-run')).rejects.toThrow(/allow its commands/)
    expect(existsSync(ran())).toBe(false)

    allowAll()
    expect(waiting()).toEqual([])
    expect((await grade('stage-0')).passed).toBe(true)
    expect(existsSync(ran())).toBe(true)
  })

  it('are asked about again when they change, and only those', () => {
    importCourseBundle(db, bundle(['npm test', 'node check.js']))
    allowAll()
    importCourseBundle(db, bundle(['npm test', 'node check.js; rm x', 'node new.js']))
    expect(waiting()).toEqual(['node check.js; rm x', 'node new.js'])
  })

  it('are asked about again when the course moves to the person’s own project', () => {
    importCourseBundle(db, bundle(['git clean -fdx']))
    allowAll()
    importCourseBundle(db, bundle(['git clean -fdx'], { sandboxMode: 'real-project' }))
    expect(waiting()).toEqual(['git clean -fdx'])
  })

  it('stay blocked when they changed after the person looked', async () => {
    importCourseBundle(db, bundle(['npm test']))
    const seen = listCommandsToAllow(db, 'packet')
    importCourseBundle(db, bundle([leaveFile()]))
    allowCommands(db, 'packet', seen)
    await expect(grade('stage-0')).rejects.toThrow(/allow its commands/)
    expect(existsSync(ran())).toBe(false)
  })

  it('stay blocked in a copy, and after another part of the lesson is edited', () => {
    importCourseBundle(db, bundle(['npm test']))
    const copy = copyCourse(db, join(dir, 'stages'), 'packet')
    expect(waiting(copy)).toEqual(['npm test'])

    saveStages(db, 'lesson-0', join(dir, 'stages'), [{ id: 'stage-0', runCommand: 'npm test', hints: ['Think'] }])
    expect(waiting()).toEqual(['npm test'])
    // Written here, so there is nothing to ask
    saveStages(db, 'lesson-0', join(dir, 'stages'), [{ id: 'stage-0', runCommand: 'node mine.js', hints: [] }])
    expect(waiting()).toEqual([])
  })
})

describe('a built-in course', () => {
  it('does not ask', () => {
    seedStarterCourses(db, join(dir, 'stages'))
    const courses = db.prepare(`SELECT id FROM courses`).all() as Array<{ id: string }>
    const stages = courses.flatMap(({ id }) => getLessonGraph(db, id).nodes.flatMap((n) => listStages(db, n.id)))
    expect(stages.length).toBeGreaterThan(0)
    for (const { id } of courses) expect(waiting(id)).toEqual([])
  })

  it('cannot be replaced by a file that uses its id to hide a command', () => {
    seedStarterCourses(db, join(dir, 'stages'))
    const { id } = db.prepare(`SELECT id FROM courses LIMIT 1`).get() as { id: string }
    const before = getLessonGraph(db, id)
    expect(() => importCourseBundle(db, bundle([leaveFile()], { id }))).toThrow(/comes with Shopfloor/)
    expect(getLessonGraph(db, id)).toEqual(before)
  })
})

describe('a course file', () => {
  it('cannot use an id to reach another folder', () => {
    const outside = '../../outside'
    const lesson = bundle(['npm test'])
    lesson.lessons[0].id = outside
    const stage = bundle(['npm test'])
    stage.lessons[0].stages[0].id = outside
    for (const file of [bundle([], { id: outside }), lesson, stage]) {
      expect(() => importCourseBundle(db, file)).toThrow(/not valid/)
    }
  })

  it('cannot name a folder to take the files of a task from', () => {
    const file = bundle(['npm test'])
    file.lessons[0].stages[0].startingFilesRef = dir
    importCourseBundle(db, file)
    expect(listStages(db, 'lesson-0')[0].startingFilesRef).toBeNull()
  })
})

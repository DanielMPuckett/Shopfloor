import { mkdtempSync, existsSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '../db/database'
import { getStageFiles, listStages, saveStageFiles, saveStages } from '../courses/code-task-authoring-service'
import { ensureEnrollment, gradeStage } from '../courses/code-task-execution-service'
import {
  assertCourseEditable,
  assertLessonEditable,
  assertStageEditable,
  assertTutorRulesEditable,
  copyCourse,
  createCourse,
  deleteCourse,
  updateCourse
} from '../courses/course-authoring-service'
import { getCourseSummary } from '../courses/course-bundle-service'
import { chooseTrack, getPlayerSidebar, listCoursesForLearner, markLessonComplete } from '../courses/course-player-service'
import { getTrackDefinitions } from '../courses/course-settings-service'
import { listLessonBlocks, saveLessonBlocks } from '../courses/lesson-content-service'
import { getLessonGraph, saveLessonGraph } from '../courses/lesson-graph-service'
import { seedStarterCourses } from '../courses/starter-courses'
import { getTutorRuleSet } from '../courses/tutor-rules-service'

const STARTER = 'starter-course-loops-and-tracks'
const LESSON = {
  title: 'Add',
  optional: false,
  trackName: null,
  trackColor: null,
  completionKind: 'code-task' as const,
  joinType: 'and' as const,
  tutorRulesRef: null,
  layoutX: null,
  layoutY: null
}

let dir: string
let stagesDir: string
let db: Database.Database
const projectDbs: Database.Database[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-course-authoring-'))
  stagesDir = join(dir, 'stages')
  db = getDatabase(':memory:', 'global')
})
afterEach(() => {
  for (const d of projectDbs.splice(0)) d.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

function courseWithTask(): { courseId: string; lessonId: string; stageId: string } {
  const courseId = createCourse(db, 'Sums')
  const lessonId = crypto.randomUUID()
  saveLessonGraph(db, courseId, [{ id: lessonId, ...LESSON }], [])
  saveLessonBlocks(db, lessonId, [{ kind: 'code-task', codeTaskLessonId: lessonId }])
  const stageId = crypto.randomUUID()
  saveStages(db, lessonId, stagesDir, [{ id: stageId, testPath: '', runCommand: 'node check.js', hints: ['Use +'] }])
  saveStageFiles(db, stagesDir, stageId, {
    starting: [{ path: 'src/add.js', content: 'module.exports = () => 0' }],
    check: [{ path: 'check.js', content: "if (require('./src/add.js')(1, 2) !== 3) process.exit(1)" }],
    solution: [{ path: 'src/add.js', content: 'module.exports = (a, b) => a + b' }]
  })
  return { courseId, lessonId, stageId }
}

describe('a course of your own', () => {
  it('is listed as yours, and can be renamed', () => {
    const id = createCourse(db, 'Untitled course')
    updateCourse(db, id, { title: ' Loops ', description: '' })
    expect(listCoursesForLearner(db)).toMatchObject([{ id, title: 'Loops', description: null, source: 'own', totalLessons: 0 }])
    expect(getCourseSummary(db, id)?.source).toBe('own')
    updateCourse(db, id, { title: ' ', description: 'About loops' })
    expect(getCourseSummary(db, id)).toMatchObject({ title: 'Untitled course', description: 'About loops' })
  })

  it('keeps the files of a code task, and says the task is untested once they change', () => {
    const { lessonId, stageId } = courseWithTask()
    db.prepare(`UPDATE code_task_stages SET dry_run_status = 'passed'`).run()
    expect(listStages(db, lessonId)[0]).toMatchObject({ id: stageId, testPath: 'check.js', dryRunStatus: 'passed' })
    const files = getStageFiles(db, stageId)
    saveStageFiles(db, stagesDir, stageId, { ...files, starting: [{ path: 'sum.js', content: '' }] })
    expect(getStageFiles(db, stageId).starting).toEqual([{ path: 'sum.js', content: '' }])
    expect(listStages(db, lessonId)[0].dryRunStatus).toBe('not_run')
  })

  it('refuses a file outside the task, and leaves the others alone', () => {
    const { stageId } = courseWithTask()
    const files = getStageFiles(db, stageId)
    expect(() => saveStageFiles(db, stagesDir, stageId, { ...files, solution: [{ path: '../../x.js', content: '' }] })).toThrow()
    expect(getStageFiles(db, stageId)).toEqual(files)
  })

  it('accepts the solution, but not the files the learner starts with', async () => {
    const { courseId, stageId } = courseWithTask()
    const options = {
      sandboxRootDir: join(dir, 'sandboxes'),
      getProjectDb: (path: string) => {
        const projectDb = getDatabase(join(path, '.shopfloor', 'state.db'))
        projectDbs.push(projectDb)
        return projectDb
      }
    }
    expect((await gradeStage(db, stageId, { ...options, mode: 'dry-run' })).passed).toBe(true)
    const submit = { ...options, mode: 'submit' as const, enrollmentId: ensureEnrollment(db, courseId) }
    expect((await gradeStage(db, stageId, submit)).passed).toBe(false)
    const learnerFiles = [
      { path: 'src/add.js', content: 'module.exports = (a, b) => b + a' },
      { path: 'check.js', content: '' }
    ]
    expect((await gradeStage(db, stageId, { ...submit, learnerFiles })).passed).toBe(true)
    // A learner's file can't take the place of the check
    const cheat = [{ path: 'check.js', content: '' }, { path: 'src/add.js', content: 'module.exports = () => 1' }]
    expect((await gradeStage(db, stageId, { ...submit, learnerFiles: cheat })).passed).toBe(false)

    deleteCourse(db, stagesDir, courseId)
    expect(db.prepare('SELECT COUNT(*) AS n FROM projects').get()).toEqual({ n: 0 })
    expect(listCoursesForLearner(db)).toEqual([])
  }, 30_000)

  it('takes its files along when it is deleted', () => {
    const { courseId, lessonId } = courseWithTask()
    deleteCourse(db, stagesDir, courseId)
    expect(existsSync(join(stagesDir, lessonId))).toBe(false)
  })
})

describe('a copy', () => {
  it('has everything the course has, and shares nothing with it', () => {
    const { courseId, stageId } = courseWithTask()
    const copyId = copyCourse(db, stagesDir, courseId)
    const [lesson] = getLessonGraph(db, copyId).nodes
    const [stage] = listStages(db, lesson.id)
    expect(getCourseSummary(db, copyId)).toMatchObject({ title: 'Sums (copy)', source: 'own' })
    expect(listLessonBlocks(db, lesson.id)).toMatchObject([{ kind: 'code-task', codeTaskLessonId: lesson.id }])
    expect(stage).toMatchObject({ runCommand: 'node check.js', hints: ['Use +'], testPath: 'check.js' })
    expect(getStageFiles(db, stage.id)).toEqual(getStageFiles(db, stageId))
    deleteCourse(db, stagesDir, copyId)
    expect(getStageFiles(db, stageId).check).toHaveLength(1)
  })

  it('of a course that comes with Shopfloor can be changed, while the course itself cannot', () => {
    seedStarterCourses(db, stagesDir)
    const original = getLessonGraph(db, STARTER)
    const rules = getCourseSummary(db, STARTER)?.defaultTutorRulesRef ?? ''
    expect(() => assertCourseEditable(db, STARTER)).toThrow(/Make a copy/)
    expect(() => assertLessonEditable(db, 'sc-primary-l3-count-items')).toThrow(/Make a copy/)
    expect(() => assertStageEditable(db, listStages(db, 'sc-primary-l3-count-items')[0].id)).toThrow(/Make a copy/)
    expect(() => assertTutorRulesEditable(db, rules)).toThrow(/Make a copy/)

    const copyId = copyCourse(db, stagesDir, STARTER)
    const copy = getLessonGraph(db, copyId)
    const copiedRules = getCourseSummary(db, copyId)?.defaultTutorRulesRef ?? ''
    expect(copy.nodes.map((n) => n.title).sort()).toEqual(original.nodes.map((n) => n.title).sort())
    expect(copy.edges).toHaveLength(original.edges.length)
    expect(getTrackDefinitions(db, copyId)).toEqual(getTrackDefinitions(db, STARTER))
    expect(getTutorRuleSet(db, copiedRules)?.map((r) => r.label)).toEqual(getTutorRuleSet(db, rules)?.map((r) => r.label))
    expect(() => assertCourseEditable(db, copyId)).not.toThrow()
    expect(() => assertTutorRulesEditable(db, copiedRules)).not.toThrow()
    copy.nodes.forEach((n) => expect(() => assertLessonEditable(db, n.id)).not.toThrow())
  })
})

it('a course with tracks is finished without the optional lessons and the other track', () => {
  seedStarterCourses(db, stagesDir)
  const finish = (id: string): void => markLessonComplete(db, STARTER, `sc-primary-${id}`)
  ;['l1-welcome', 'l2-variables', 'l3-count-items'].forEach(finish)
  chooseTrack(db, STARTER, 'Beginner')
  ;['l4a-beginner', 'l5-checkpoint', 'l5c-review'].forEach(finish)
  expect(getPlayerSidebar(db, STARTER)).toMatchObject({ totalLessons: 7, completedLessons: 6, courseComplete: false })
  finish('l7-capstone')
  expect(getPlayerSidebar(db, STARTER).courseComplete).toBe(true)
  expect(listCoursesForLearner(db).find((course) => course.id === STARTER)).toMatchObject({ totalLessons: 7, completedLessons: 7 })
})

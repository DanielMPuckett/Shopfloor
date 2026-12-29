// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodeTaskStageSummary, GradeOpenEndedQuizResponseResult, LessonBlock, PlayerSidebar } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { CoursePlayer } from '../CoursePlayer'

vi.mock('@components/code/MonacoEditor', () => ({
  MonacoEditor: ({ value, options, onChange }: { value: string; options: { ariaLabel: string }; onChange: (v: string) => void }) => (
    <textarea aria-label={options.ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />
  )
}))

const QUIZ: LessonBlock = {
  id: 'quiz',
  kind: 'quiz',
  questions: [
    { id: 'q1', questionType: 'multiple-choice', prompt: '1 + 2?', options: [{ id: 'a', text: '12' }, { id: 'b', text: '3' }], correctOptionId: 'b' }
  ]
}
const WRITTEN: LessonBlock = {
  id: 'written',
  kind: 'quiz',
  questions: [{ id: 'q2', questionType: 'open-ended', prompt: 'Why?', expectedAnswer: 'Because it adds up' }]
}
const CODE: LessonBlock = { id: 'code', kind: 'code-task', codeTaskLessonId: 'l' }
const stage = (id: string): CodeTaskStageSummary => ({
  id, stageOrder: 0, startingFilesRef: null, testPath: '', runCommand: 'node check.js', dryRunStatus: 'passed', hints: ['Think', 'Use +']
})

const setRealProject = vi.fn(async () => undefined)
const completeLesson = vi.fn(async () => undefined)
const submitStage = vi.fn(async (_id: string, _files?: unknown) => ({ passed: true, output: '' }))
const gradeOpenEnded = vi.fn(async (): Promise<GradeOpenEndedQuizResponseResult> => ({ ok: false, message: 'No AI is set up.' }))

async function play(blocks: LessonBlock[], stages: CodeTaskStageSummary[] = [], sandboxMode: 'sandbox' | 'real-project' = 'sandbox'): Promise<void> {
  const sidebar = (done: boolean): PlayerSidebar => ({
    courseTitle: 'Sums',
    lessons: [{ id: 'l', title: 'Adding', status: done ? 'done' : 'current', trackName: null, trackColor: null, completionKind: 'view' }],
    trackChoice: null, currentTrack: null, totalLessons: 1, completedLessons: done ? 1 : 0, courseComplete: done
  })
  stubApi({
    courses: {
      get: async () => ({ id: 'c', title: 'Sums', description: null, sandboxMode, defaultTutorRulesRef: null, source: 'own' }),
      getEnrollment: async () => ({ enrollmentId: 'e', currentTrack: null, realProjectId: null, lastSeenVersionStamp: null }),
      getSidebar: async () => sidebar(completeLesson.mock.calls.length > 0),
      completeLesson,
      setRealProject
    },
    projects: { list: async () => [], createPractice: async () => ({ id: 'p', name: 'practice', path: '/practice', createdAt: 1, updatedAt: 1 }) },
    lessonContent: { listBlocks: async () => blocks, gradeOpenEnded },
    codeTask: {
      listStages: async () => stages,
      getFiles: async () => ({ starting: [{ path: 'main.js', content: 'start' }], check: [], solution: [] }),
      submitStage
    }
  })
  renderPage(<CoursePlayer courseId="c" />, '/learn/:courseId', '/learn/c')
  await screen.findByRole('heading', { name: 'Adding' })
}
const finished = (): Promise<unknown> => waitFor(() => expect(screen.getByText('Course finished')).toBeTruthy())

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('playing a course', () => {
  it('finishes a lesson to read with a button', async () => {
    await play([{ id: 't', kind: 'text', textBody: 'Read me' }])
    await userEvent.click(await screen.findByRole('button', { name: 'Finish lesson' }))
    expect(completeLesson).toHaveBeenCalledWith('c', 'l')
    await finished()
    expect(screen.getByText('Read me')).toBeTruthy()
  })

  it('finishes a quiz only with the right answers', async () => {
    await play([QUIZ])
    await userEvent.click(await screen.findByLabelText('12'))
    await userEvent.click(screen.getByRole('button', { name: 'Check answers' }))
    expect(await screen.findByText('Not right yet')).toBeTruthy()
    expect(completeLesson).not.toHaveBeenCalled()
    await userEvent.click(screen.getByLabelText('3'))
    await userEvent.click(screen.getByRole('button', { name: 'Check answers' }))
    await finished()
  })

  it('has the AI grade a written answer', async () => {
    gradeOpenEnded.mockResolvedValueOnce({ ok: true, grade: { dimension: 'correctness', grade: 'B', rationale: 'Good enough.' } })
    await play([WRITTEN])
    await userEvent.type(await screen.findByLabelText('Why?', { selector: 'textarea' }), 'It adds up')
    await userEvent.click(screen.getByRole('button', { name: 'Check answers' }))
    expect(await screen.findByText('Good enough.')).toBeTruthy()
    expect(gradeOpenEnded).toHaveBeenCalledWith('q2', 'It adds up')
    await finished()
  })

  it('lets the learner compare a written answer when nothing can grade it', async () => {
    await play([WRITTEN])
    await userEvent.type(await screen.findByLabelText('Why?', { selector: 'textarea' }), 'It adds up')
    await userEvent.click(screen.getByRole('button', { name: 'Check answers' }))
    expect(await screen.findByText('No AI is set up.')).toBeTruthy()
    expect(screen.getByText('Because it adds up')).toBeTruthy()
    expect(completeLesson).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Mine says the same' }))
    await finished()
  })

  it('checks the code the learner wrote, one stage after the other', async () => {
    await play([CODE], [stage('s1'), stage('s2')])
    await userEvent.type(await screen.findByLabelText('main.js'), '!')
    submitStage.mockResolvedValueOnce({ passed: false, output: 'expected 3' })
    await userEvent.click(screen.getByRole('button', { name: 'Check my work' }))
    expect(await screen.findByText('expected 3')).toBeTruthy()
    expect(submitStage).toHaveBeenCalledWith('s1', [{ path: 'main.js', content: 'start!' }])

    await userEvent.click(screen.getByRole('button', { name: 'Show a hint' }))
    expect(screen.getByText('Think')).toBeTruthy()
    expect(screen.queryByText('Use +')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Check my work' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Next stage' }))
    expect(completeLesson).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Check my work' }))
    await finished()
  })

  it('makes a practice project in the lesson itself', async () => {
    await play([CODE], [stage('s1')], 'real-project')
    await userEvent.click(await screen.findByRole('button', { name: 'Make a practice project' }))
    expect(await screen.findByRole('button', { name: 'Open the project' })).toBeTruthy()
    expect(setRealProject).toHaveBeenCalledWith('c', 'p')
    await userEvent.click(screen.getByRole('button', { name: 'Use another project' }))
    expect(await screen.findByRole('button', { name: 'Make a practice project' })).toBeTruthy()
  })

  it('keeps unfinished code, and goes back to the start when asked', async () => {
    localStorage.setItem('shopfloor:course-work:s1', JSON.stringify({ files: [{ path: 'main.js', content: 'mine' }], passed: false }))
    await play([CODE], [stage('s1')])
    expect(await screen.findByDisplayValue('mine')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Start over' }))
    expect(screen.getByDisplayValue('start')).toBeTruthy()
  })

  it('needs both the quiz and the code task of a lesson', async () => {
    await play([QUIZ, CODE], [stage('s1')])
    await userEvent.click(await screen.findByRole('button', { name: 'Check my work' }))
    expect(await screen.findByText('Passed')).toBeTruthy()
    expect(completeLesson).not.toHaveBeenCalled()
    await userEvent.click(screen.getByLabelText('3'))
    await userEvent.click(screen.getByRole('button', { name: 'Check answers' }))
    await finished()
  })
})

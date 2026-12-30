// @vitest-environment happy-dom
import * as React from 'react'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodeTaskFiles, CourseSummary, EnrollmentState, LearnerCourseSummary, LessonBlock, LessonGraph } from '@shared/ipc-types'
import { useAutosave, type Autosave } from '@renderer/lib/use-autosave'
import { PROJECT, renderPage, stubApi } from '@renderer/testing/render-page'
import { CourseBuilder } from '../CourseBuilder'
import { CourseListPage } from '../CourseListPage'
import { cleanPath } from '../CodeFiles'
import { edgesWithout, lessonsAfter, newLesson } from '../lessonGraph'

vi.mock('@components/code/MonacoEditor', () => ({
  MonacoEditor: ({ value, options, onChange }: { value: string; options: { ariaLabel: string }; onChange: (v: string) => void }) => (
    <textarea aria-label={options.ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} />
  )
}))

const COURSE: CourseSummary = {
  id: 'c', title: 'Sums', description: null, sandboxMode: 'sandbox', defaultTutorRulesRef: null, source: 'own'
}
const first = { ...newLesson('First'), id: 'first' }
const second = { ...newLesson('Second'), id: 'second' }

const enrolledWith = (realProjectId: string | null): EnrollmentState => ({
  enrollmentId: 'e', currentTrack: null, realProjectId, lastSeenVersionStamp: null
})
const courses = {
  get: vi.fn(async () => COURSE),
  getGraph: vi.fn(async (): Promise<LessonGraph> => ({ nodes: [first, second], edges: [{ fromLessonId: 'first', toLessonId: 'second' }] })),
  getTrackDefinitions: vi.fn(async () => []),
  saveTrackDefinitions: vi.fn(async () => undefined),
  saveGraph: vi.fn(async (_id: string, _nodes: LessonGraph['nodes'], _edges: LessonGraph['edges']) => undefined),
  update: vi.fn(async () => undefined),
  getEnrollment: vi.fn(async () => enrolledWith(null)),
  setRealProject: vi.fn(async () => undefined),
  deleteLesson: vi.fn(async () => undefined),
  delete: vi.fn(async () => undefined)
}
const lessonContent = {
  listBlocks: vi.fn(async (): Promise<LessonBlock[]> => []),
  saveBlocks: vi.fn(async (_id: string, _blocks: unknown) => undefined),
  generateFromDescription: vi.fn()
}
const codeTask = {
  listStages: vi.fn(async () => []),
  saveStages: vi.fn(async (_id: string, _stages: unknown) => []),
  getFiles: vi.fn(),
  saveFiles: vi.fn(async (_id: string, _files: CodeTaskFiles) => undefined),
  dryRunStage: vi.fn(async () => ({ passed: false, output: 'expected 3' }))
}

const saved = (): Promise<unknown> => waitFor(() => expect(screen.getByText('Saved')).toBeTruthy(), { timeout: 3000 })
const pressed = (name: RegExp): string | null => screen.getByRole('button', { name }).getAttribute('aria-pressed')

async function openBuilder(): Promise<void> {
  stubApi({
    courses,
    lessonContent,
    codeTask,
    projects: { list: async () => [PROJECT] },
    tutorRules: { get: async () => [], save: async () => undefined }
  })
  renderPage(<CourseBuilder courseId="c" />, '/learn/:courseId/edit', '/learn/c/edit')
  await screen.findByDisplayValue('Sums')
}

beforeEach(() => vi.clearAllMocks())

describe('Learn', () => {
  const list = (source: LearnerCourseSummary['source'], title: string): LearnerCourseSummary => ({
    id: title, title, description: null, source, totalLessons: 2, completedLessons: 0
  })

  it('makes a course, and edits yours but only copies a built-in one', async () => {
    const copy = vi.fn(async () => 'copied')
    stubApi({ toolLessons: { progress: async () => [] }, courses: { list: async () => [list('set', 'Built in'), list('own', 'Mine')], create: async () => 'new', copy } })
    const page = renderPage(<CourseListPage />, '/learn', '/learn')
    const builtIn = within(await screen.findByRole('listitem', { name: 'Built in' }))
    expect(builtIn.queryByRole('button', { name: 'Edit' })).toBeNull()
    await userEvent.click(builtIn.getByRole('button', { name: 'Copy' }))
    expect(copy).toHaveBeenCalledWith('Built in')
    expect(screen.getByTestId('address').textContent).toBe('/learn/copied/edit')

    page.unmount()
    renderPage(<CourseListPage />, '/learn', '/learn')
    await userEvent.click(within(await screen.findByRole('listitem', { name: 'Mine' })).getByRole('button', { name: 'Edit' }))
    expect(screen.getByTestId('address').textContent).toBe('/learn/Mine/edit')
  })

  it('says why a course could not be made', async () => {
    stubApi({ toolLessons: { progress: async () => [] }, courses: { list: async () => [], create: async () => { throw new Error('disk is full') } } })
    renderPage(<CourseListPage />, '/learn', '/learn')
    await userEvent.click(await screen.findByRole('button', { name: 'New course' }))
    expect((await screen.findByRole('alert')).textContent).toBe('disk is full')
  })
})

describe('the course builder', () => {
  it('does not open a course that comes with Shopfloor', async () => {
    courses.get.mockResolvedValueOnce({ ...COURSE, source: 'set' })
    stubApi({ courses })
    renderPage(<CourseBuilder courseId="c" />, '/learn/:courseId/edit', '/learn/c/edit')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Make a copy/)
  })

  it('adds a lesson after the open one, and saves it', async () => {
    await openBuilder()
    await userEvent.click(screen.getByRole('button', { name: /Second/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Add lesson' }))
    const title = screen.getByLabelText('Lesson title')
    await userEvent.clear(title)
    await userEvent.type(title, 'Third')
    await saved()
    const [, nodes, edges] = courses.saveGraph.mock.lastCall ?? []
    expect(nodes?.map((n) => n.title)).toEqual(['First', 'Second', 'Third'])
    expect(edges?.at(1)).toEqual({ fromLessonId: 'second', toLessonId: nodes?.[2].id })
  })

  it('never offers a lesson that comes later as the one to open after', async () => {
    await openBuilder()
    expect(pressed(/^First/)).toBe('true')
    expect(screen.queryByRole('checkbox', { name: 'Second' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /^Second/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'First' }))
    await saved()
    expect(courses.saveGraph.mock.lastCall?.[2]).toEqual([])
  })

  it('writes a quiz, which makes the lesson one that a quiz finishes', async () => {
    await openBuilder()
    await userEvent.click(await screen.findByRole('button', { name: 'Add quiz' }))
    await userEvent.type(screen.getByLabelText('Text of question 1'), 'What is 1 + 2?')
    await userEvent.type(screen.getByLabelText('Answer 1 of question 1'), '12')
    await userEvent.type(screen.getByLabelText('Answer 2 of question 1'), '3')
    await userEvent.click(screen.getByLabelText('Answer 2 of question 1 is right'))
    await saved()
    expect(lessonContent.saveBlocks.mock.lastCall?.[0]).toBe('first')
    expect(lessonContent.saveBlocks.mock.lastCall?.[1]).toMatchObject([
      { kind: 'quiz', questions: [{ prompt: 'What is 1 + 2?', options: [{ text: '12' }, { text: '3', id: expect.any(String) }] }] }
    ])
    const [{ questions }] = lessonContent.saveBlocks.mock.lastCall?.[1] as [{ questions: Array<{ options: Array<{ id: string }>; correctOptionId: string }> }]
    expect(questions[0].correctOptionId).toBe(questions[0].options[1].id)
    expect(courses.saveGraph.mock.lastCall?.[1][0].completionKind).toBe('quiz')
  })

  it('puts the parts of a lesson in another order', async () => {
    lessonContent.listBlocks.mockResolvedValueOnce([
      { id: 'a', kind: 'text', textBody: 'one' },
      { id: 'b', kind: 'text', textBody: 'two' }
    ])
    await openBuilder()
    await userEvent.click(await screen.findByRole('button', { name: 'Move text 2 up' }))
    await saved()
    expect(lessonContent.saveBlocks.mock.lastCall?.[1]).toMatchObject([{ textBody: 'two' }, { textBody: 'one' }])
  })

  it('saves the files of a code task before testing its check', async () => {
    await openBuilder()
    await userEvent.click(await screen.findByRole('button', { name: 'Add code task' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Solution' }))
    await userEvent.type(screen.getByLabelText('main.js'), 'done')
    expect(screen.getByText('Not tested')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Test the check' }))
    expect(await screen.findByText('The check does not accept the solution')).toBeTruthy()
    expect(screen.getByText('expected 3')).toBeTruthy()
    expect(codeTask.saveFiles.mock.lastCall?.[1].solution).toEqual([{ path: 'main.js', content: 'done' }])
    const order = [courses.saveGraph, lessonContent.saveBlocks, codeTask.saveStages, codeTask.saveFiles, codeTask.dryRunStage]
    const calledAt = order.map((call) => call.mock.invocationCallOrder[0])
    expect(calledAt).toEqual([...calledAt].sort((a, b) => a - b))
  })

  it('asks in which project to test a check, once', async () => {
    courses.get.mockResolvedValueOnce({ ...COURSE, sandboxMode: 'real-project' })
    await openBuilder()
    await userEvent.click(await screen.findByRole('button', { name: 'Add code task' }))
    const test = await screen.findByRole('button', { name: 'Test the check' })
    await userEvent.click(test)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.getByText('Not tested')).toBeTruthy())
    expect(codeTask.dryRunStage).not.toHaveBeenCalled()

    await userEvent.click(test)
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: PROJECT.name }))
    expect(await screen.findByText('The check does not accept the solution')).toBeTruthy()
    expect(courses.setRealProject).toHaveBeenCalledWith('c', PROJECT.id)
    expect(screen.getByText(`Project: ${PROJECT.name}`)).toBeTruthy()

    courses.getEnrollment.mockResolvedValueOnce(enrolledWith(PROJECT.id))
    await userEvent.click(test)
    await waitFor(() => expect(codeTask.dryRunStage).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows why it could not save, and saves on another try', async () => {
    await openBuilder()
    courses.update.mockRejectedValueOnce(new Error('disk is full'))
    await userEvent.type(screen.getByLabelText('Course title'), '!')
    expect(await screen.findByText('Not saved: disk is full', {}, { timeout: 3000 })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await saved()
    expect(courses.update).toHaveBeenLastCalledWith('c', { title: 'Sums!', description: '' })
  })

  it('lets lessons follow a track that gets another name', async () => {
    await openBuilder()
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add track' }))
    const name = screen.getByLabelText('Track name')
    await userEvent.clear(name)
    await userEvent.type(name, 'Fast')
    await userEvent.tab()
    await saved()
    expect(courses.saveTrackDefinitions).toHaveBeenLastCalledWith('c', [{ name: 'Fast', color: '' }])
  })

  it('asks before it deletes a lesson, and joins the ones around it', async () => {
    await openBuilder()
    await userEvent.click(screen.getByRole('button', { name: 'Delete lesson' }))
    expect(courses.deleteLesson).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete lesson' }))
    await saved()
    expect(courses.deleteLesson).toHaveBeenCalledWith('first')
    expect(courses.saveGraph.mock.lastCall?.[1].map((n) => n.id)).toEqual(['second'])
  })
})

describe('the order of lessons', () => {
  const edge = (fromLessonId: string, toLessonId: string): { fromLessonId: string; toLessonId: string } => ({ fromLessonId, toLessonId })
  it('knows what comes later, also when lessons wait for each other', () => {
    expect([...lessonsAfter('a', [edge('a', 'b'), edge('b', 'c'), edge('c', 'a')])]).toEqual(['b', 'c', 'a'])
  })
  it('closes the gap that a lesson leaves, without doubles', () => {
    expect(edgesWithout('b', [edge('a', 'b'), edge('b', 'c'), edge('b', 'd'), edge('a', 'c')])).toEqual([edge('a', 'c'), edge('a', 'd')])
  })
})

it('only takes file names inside the task', () => {
  expect(cleanPath(' src\\add.js ')).toBe('src/add.js')
  for (const path of ['', '../x', '/etc/x', 'a//b', 'C:/x']) expect(cleanPath(path)).toBeNull()
})

it('saves what was typed last, once, and on the way out', async () => {
  let autosave: Autosave | undefined
  function Page(): null {
    autosave = useAutosave(60_000)
    return null
  }
  const calls: string[] = []
  const page = renderPage(<Page />, '/', '/')
  const save = (what: string) => async (): Promise<void> => void calls.push(what)
  act(() => {
    autosave?.queue('title', save('old title'))
    autosave?.queue('files', save('files'))
    autosave?.queue('title', save('new title'))
    autosave?.queue('lesson:1:x', save('gone'))
    autosave?.drop('lesson:1:')
  })
  page.unmount()
  await waitFor(() => expect(calls).toEqual(['new title', 'files']))
})

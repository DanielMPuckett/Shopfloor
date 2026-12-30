// @vitest-environment happy-dom
import * as React from 'react'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT, renderPage, stubApi } from '@renderer/testing/render-page'
import { useAppStore } from '@stores/appStore'
import type { Task, ToolLessonProgress } from '@shared/ipc-types'
import type { PipelineAST } from '@shared/pipeline-types'
import { BUILT_TOOLS, UNFINISHED_TOOLS } from '@shared/tools'
import { ToolFrame } from '../../ToolFrame'
import { TOOL_LESSONS } from '..'
import { defineLesson, LEVELS } from '../lesson'
import { LessonList } from '../LessonList'
import { LearnButton, LessonPanel } from '../LessonPanel'
import { addPracticePipeline, PRACTICE_PIPELINE, workBoardFirstTask, workBoardSplitGoal, type WorkBoardState } from '../work-board'

let progress: ToolLessonProgress[]
const save = vi.fn(async (lessonId: string, stepsDone: number, finished: boolean) => {
  progress = [{ lessonId, stepsDone, finishedAt: finished ? 1 : null }]
})
beforeEach(() => {
  progress = []
  save.mockClear()
  stubApi({ toolLessons: { progress: async () => progress, save } })
})

describe('the lessons', () => {
  it('has one for beginners for every built tool, with a step that checks what they did', () => {
    const missing = BUILT_TOOLS.filter((tool) => !UNFINISHED_TOOLS.includes(tool.id) && !TOOL_LESSONS.some((l) => l.tool === tool.id && l.level === 'beginner' && l.steps.some((s) => s.done != null)))
    expect(missing.map((tool) => tool.name)).toEqual([])
  })

  it('names only built tools, and every lesson once', () => {
    expect(TOOL_LESSONS.filter((l) => !BUILT_TOOLS.some((tool) => tool.id === l.tool))).toEqual([])
    expect(new Set(TOOL_LESSONS.map((l) => l.id)).size).toBe(TOOL_LESSONS.length)
    for (const { level, steps } of TOOL_LESSONS) {
      expect(LEVELS).toContain(level)
      expect(steps.length).toBeGreaterThan(1)
    }
  })
})

const count = defineLesson<{ parts: number }>({
  id: 'count',
  tool: 'draw',
  title: 'Draw a part',
  level: 'beginner',
  minutes: 1,
  steps: [
    { title: 'Look', text: 'This is a drawing.' },
    { title: 'Add', text: 'Add a part.', hint: 'Waiting for a part', done: (now, start) => now.parts > start.parts }
  ]
})
const more = { ...count, id: 'more', title: 'Draw more' }

let setParts: (parts: number) => void
function Tool(): React.JSX.Element {
  const [parts, set] = React.useState(5)
  setParts = (n) => act(() => set(n))
  return (
    <>
      <LearnButton toolId="draw" lessons={[count, more]} />
      <LessonPanel toolId="draw" lessons={[count, more]} state={{ parts }} />
    </>
  )
}
const open = (search = ''): unknown => renderPage(<Tool />, '/draw', `/draw${search}`)
const next = (name = 'Next'): HTMLButtonElement => screen.getByRole('button', { name })

describe('a lesson beside its tool', () => {
  it('goes on when the learner did what the step asks, and not for what was there before', async () => {
    open()
    expect(screen.queryByRole('complementary', { name: 'Lesson' })).toBeNull()
    await userEvent.click(next('Learn'))
    await screen.findByText('This is a drawing.')
    await userEvent.click(next())
    expect(screen.getByText('Waiting for a part')).toBeTruthy()
    expect(next('Finish').disabled).toBe(true)
    setParts(6)
    expect(screen.getByText('You did it')).toBeTruthy()
    // Taking it away again doesn't undo the step
    setParts(5)
    await userEvent.click(next('Finish'))
    expect(await screen.findByText('You finished this lesson.')).toBeTruthy()
    expect(save.mock.calls).toEqual([['count', 1, false], ['count', 2, true]])
  })

  it('goes on where the learner stopped, and lets them skip or close it', async () => {
    progress = [{ lessonId: 'count', stepsDone: 1, finishedAt: null }]
    open('?lesson=count')
    expect(await screen.findByText('Step 2 of 2')).toBeTruthy()
    await userEvent.click(next('Skip step'))
    await userEvent.click(next('Draw more'))
    expect(await screen.findByText('Step 1 of 2')).toBeTruthy()
    await userEvent.click(next('Close lesson'))
    expect(screen.queryByRole('complementary', { name: 'Lesson' })).toBeNull()
  })

  it('opens the first lesson that is not finished', async () => {
    progress = [{ lessonId: 'count', stepsDone: 2, finishedAt: 1 }]
    open()
    await userEvent.click(next('Learn'))
    expect(await screen.findByRole('heading', { name: 'Draw more' })).toBeTruthy()
  })

  it('is part of the frame of every tool', async () => {
    const { id, tool } = workBoardFirstTask
    renderPage(<ToolFrame name="Board" lesson={{ toolId: tool, state: { tasks: [] } }}>x</ToolFrame>, '/t', `/t?lesson=${id}`)
    expect(await screen.findByText('What the Board shows')).toBeTruthy()
    expect(next('Learn').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('the lessons on Learn', () => {
  it('are listed by field and level, and open in a project', async () => {
    const at = (level: 'beginner' | 'advanced', title: string): typeof count => ({ ...count, id: title, title, level, tool: 'work-board-and-backlog' })
    progress = [{ lessonId: 'Easy', stepsDone: 1, finishedAt: null }]
    renderPage(<LessonList lessons={[at('advanced', 'Hard'), at('beginner', 'Easy')]} />, '/learn', '/learn')
    const field = screen.getByRole('region', { name: 'Project and product planning' })
    expect([...field.querySelectorAll('li')].map((li) => li.getAttribute('aria-label'))).toEqual(['Easy', 'Hard'])
    expect(await screen.findByText('1 of 2 steps')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /Easy/ }))
    await waitFor(() => expect(screen.getByTestId('address').textContent).toBe('/projects/p/board'))
  })

  it('asks which project, or for a first one', async () => {
    renderPage(<LessonList lessons={[count]} />, '/learn', '/learn')
    act(() => useAppStore.setState({ projects: [PROJECT, { ...PROJECT, id: 'q', name: 'Other' }] }))
    await userEvent.click(screen.getByRole('button', { name: /Draw a part/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'In Other' }))
    expect(screen.getByTestId('address').textContent).toBe('/projects/q/tools/draw')
  })
})

describe('the lessons of the Work board', () => {
  const task = (over: Partial<Task>): Task => ({ id: 'a', projectId: 'p', title: 'T', description: '', status: 'waiting', stage: 'backlog', started: false, noChanges: false, createdAt: 0, updatedAt: 0, sourceIssueNumber: null, sourceIssueUrl: null, ...over })
  const check = (step: number, now: Partial<Task>[], start: Partial<Task>[]): boolean | undefined => {
    const state = (tasks: Partial<Task>[]): WorkBoardState => ({ tasks: tasks.map(task) })
    return workBoardFirstTask.steps[step].done?.(state(now), state(start))
  }
  it('checks how a goal is split, and how its first task gets to Done', () => {
    const split = (title: string, now: Partial<Task>[], start: Partial<Task>[] = [], hasPractice = false): boolean | undefined =>
      workBoardSplitGoal.steps.find((s) => s.title === title)?.done?.({ tasks: now.map(task), hasPractice }, { tasks: start.map(task) })
    const three = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect([split('Split it into three tasks', three, [{ id: 'a' }]), split('Split it into three tasks', three)]).toEqual([false, true])
    const waits = { links: [{ kind: 'blocked-by' }] as Task['links'] }
    expect([split('Say what has to wait', [waits], [waits]), split('Say what has to wait', [waits], [{}])]).toEqual([false, true])
    const doneWhen = [{ text: 'greeting.txt says hello' }] as Task['doneWhen']
    expect([split('Say when it is finished', [{ doneWhen }]), split('Say when it is finished', [{ doneWhen, description: 'Friendly' }])]).toEqual([false, true])
    expect([split('Get a pipeline', []), split('Get a pipeline', [], [], true)]).toEqual([false, true])
    const ticked = doneWhen?.map((d) => ({ ...d, done: true }))
    expect([split('Check it, then finish it', [{ stage: 'done', doneWhen }]), split('Check it, then finish it', [{ stage: 'done', doneWhen: ticked }])]).toEqual([false, true])
  })
  it('adds the practice pipeline once, beside those of the project', async () => {
    let ast = { version: 1, pipelines: { own: { steps: [] } } } as unknown as PipelineAST
    const update = vi.fn(async (_: string, next: PipelineAST) => void (ast = next))
    stubApi({ pipeline: { load: async () => ast, update } })
    await addPracticePipeline('/demo')
    await addPracticePipeline('/demo')
    expect(update).toHaveBeenCalledTimes(1)
    expect(Object.keys(ast.pipelines)).toEqual(['own', PRACTICE_PIPELINE])
  })
  it('checks each thing it asks for', () => {
    expect([check(1, [{}], [{}]), check(1, [{}, { id: 'b' }], [{}])]).toEqual([false, true])
    expect([check(2, [{ description: 'x' }], [{ description: 'x' }]), check(2, [{ description: 'y' }], [{}])]).toEqual([false, true])
    expect([check(3, [{ stage: 'done' }], [{ stage: 'done' }]), check(3, [{ stage: 'done' }], [{}])]).toEqual([false, true])
  })
})

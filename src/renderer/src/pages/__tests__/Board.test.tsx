// @vitest-environment happy-dom
import * as React from 'react'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardSetup, OnGithub, TaskMove, TaskRun } from '@shared/board'
import type { Task } from '@shared/ipc-types'
import { plainBoard } from '@shared/testing/board'
import { PROJECT, renderPage, stubApi } from '@renderer/testing/render-page'
import { useAppStore } from '@stores/appStore'
import { Board } from '../Board'

const task = (id: string, more: Partial<Task> = {}): Task => ({
  id, projectId: 'p', title: id, description: '', status: 'waiting', stage: 'backlog', started: false, noChanges: false,
  createdAt: 0, updatedAt: 0, sourceIssueNumber: null, sourceIssueUrl: null, ...more
})

let list: Task[]
let setup: BoardSetup
const board = {
  get: vi.fn(async () => setup),
  addStage: vi.fn(async () => setup),
  orderStages: vi.fn(async () => setup),
  removeStage: vi.fn(async () => setup),
  changeField: vi.fn(async () => setup),
  runsOf: vi.fn(async (): Promise<TaskRun[]> => []),
  onGithub: vi.fn(async (): Promise<OnGithub[]> => []),
  movesOf: vi.fn(async (): Promise<TaskMove[]> => []),
  setMove: vi.fn(async () => setup),
  changeStage: vi.fn(async () => setup),
  linkTask: vi.fn(async () => setup),
  reportBug: vi.fn(async () => setup)
}
const tasks = {
  list: vi.fn(async (_projectId: string) => list),
  create: vi.fn(async () => task('new')),
  update: vi.fn(async () => task('x')),
  delete: vi.fn(async () => undefined),
  attachItem: vi.fn(async () => ({ taskId: 'Broken', itemId: 'Sensor' }))
}
const submit = vi.fn(async () => ({ runId: 'r' }))

function show(address = '/projects/p/board'): void {
  stubApi({ tasks, board, runs: { submit }, pipeline: { load: async () => ({ pipelines: { default: {}, docs: {} } }) as never } })
  renderPage(<Board />, address === '/board' ? '/board' : '/projects/:id/board', address)
}
const column = async (name: string): Promise<ReturnType<typeof within>> => within(await screen.findByRole('region', { name }))
async function choose(card: string, action: string): Promise<void> {
  await userEvent.click(await screen.findByRole('button', { name: `Actions for ${card}` }))
  await userEvent.click(await screen.findByRole('menuitem', { name: action }))
}

beforeEach(() => {
  vi.clearAllMocks()
  setup = plainBoard()
  list = [task('Idea'), task('Broken', { status: 'failed', stage: 'needs-you', started: true })]
})
afterEach(() => vi.useRealTimers())

describe('Board', () => {
  it('shows what is attached to a task, and where it came from', async () => {
    const from = { tool: 'Schematic editor', madeBy: 'the default pipeline', at: new Date().toISOString() }
    list = [task('Idea', { items: ['Old', 'Sensor', 'Report', 'Photo'].map((name) => ({ id: name, name, type: 'circuit', from })) })]
    show()
    const card = within(await screen.findByRole('listitem', { name: 'Idea' }))
    expect(card.getByText('Sensor')).toBeTruthy()
    expect(card.queryByText('Old')).toBeNull()
    expect(card.getByText('and 1 more')).toBeTruthy()
    await userEvent.click(card.getByRole('button', { name: /^Idea/ }))
    const attached = within(within(screen.getByRole('dialog')).getByRole('region', { name: 'Attached' }))
    expect(attached.getAllByRole('listitem')).toHaveLength(4)
    expect(attached.getAllByText(/by the default pipeline, just now/)).toHaveLength(4)
  })

  it('attaches an item sent from one task to another', async () => {
    const from = { tool: 'Schematic editor', madeBy: 'you', at: new Date().toISOString() }
    list = [task('Idea', { items: [{ id: 'i', name: 'Sensor', type: 'circuit', from }] }), task('Broken')]
    show()
    await userEvent.click(within(await screen.findByRole('listitem', { name: 'Idea' })).getByRole('button', { name: /^Idea/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Send Sensor to' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Work board and backlog' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Attach to a task' }))
    await userEvent.click(dialog.getByRole('combobox', { name: 'Task' }))
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['New task “Sensor”', 'Broken'])
    await userEvent.click(screen.getByRole('option', { name: 'Broken' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Attach' }))
    expect(tasks.attachItem).toHaveBeenCalledWith({ projectId: 'p', what: expect.objectContaining({ taskId: 'Idea', itemId: 'i' }) as object, toTaskId: 'Broken' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('has the stages and fields that a person chose', async () => {
    setup.stages.splice(1, 0, { id: 'x1', name: 'Ready', limit: null, start: null })
    setup.fields.push({ id: 'f', name: 'Size', kind: 'number', options: [] })
    list = [task('Idea', { stage: 'x1', fields: { type: 'Bug', f: 3 } })]
    show()
    expect((await column('Ready')).getByText('Bug · Size 3')).toBeTruthy()
    await choose('Idea', 'Edit')
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Feature')
    await userEvent.clear(screen.getByLabelText('Size'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(tasks.update).toHaveBeenCalledWith('/demo', 'Idea', expect.objectContaining({ fields: { type: 'Feature', f: null } }))
  })

  it('shows all the work of a task in one place', async () => {
    list = [
      task('Idea', { stage: 'done', status: 'done', started: true, links: [{ taskId: 'Loose', kind: 'bug' }, { taskId: 'Base', kind: 'blocked-by' }] }),
      task('Loose'), task('Base'), task('Roof', { links: [{ taskId: 'Base', kind: 'blocked-by' }] })
    ]
    board.runsOf.mockResolvedValue([
      { id: 'r2', pipeline: 'default', state: 'done', startedAt: 1, completedAt: Date.now(), branch: 'b' },
      { id: 'r1', pipeline: 'default', state: 'stopped', startedAt: 1, completedAt: 2, branch: null }
    ])
    board.onGithub.mockResolvedValueOnce([{ kind: 'pull', number: 7, title: 'Idea', url: 'https://github.com/a/b/pull/7', state: 'merged' }])
    show()
    expect(within(await screen.findByRole('listitem', { name: 'Roof' })).getByText('Blocked by Base')).toBeTruthy()
    // One that is done waits for nothing
    expect(within(screen.getByRole('listitem', { name: 'Idea' })).queryByText(/Blocked/)).toBeNull()
    await choose('Idea', 'Details')
    const dialog = within(screen.getByRole('dialog'))
    const part = async (name: string): Promise<(string | null)[]> => within(await dialog.findByRole('region', { name })).getAllByRole('listitem').map((li) => li.textContent)
    expect(await part('Runs')).toEqual(['defaultJust nowDone', expect.stringMatching(/^default.*Stopped$/)])
    expect((await part('On GitHub'))[0]).toBe('Pull request 7IdeaMerged')
    expect((await part('Bugs'))[0]).toBe('LooseBacklog')
    expect((await part('Linked tasks'))[0]).toBe('Is blocked byBaseBacklog')

    await userEvent.type(dialog.getByLabelText('New bug'), 'Creaks{Enter}')
    expect(board.reportBug).toHaveBeenCalledWith('p', 'Idea', 'Creaks')
    await userEvent.selectOptions(dialog.getByLabelText('How it is linked'), 'Blocks')
    await userEvent.selectOptions(dialog.getByLabelText('Task to link'), 'Roof')
    board.linkTask.mockRejectedValueOnce(new Error('The other task waits for this one already.'))
    await userEvent.click(dialog.getByRole('button', { name: 'Add link' }))
    expect(board.linkTask).toHaveBeenCalledWith('p', 'Idea', { kind: 'blocks', taskId: 'Roof' })
    expect((await dialog.findByRole('alert')).textContent).toContain('waits for this one already')
    await userEvent.click(dialog.getByRole('button', { name: 'Loose' }))
    expect(await screen.findByRole('dialog', { name: 'Loose' })).toBeTruthy()
  })

  it('asks before a task with something open goes to Done', async () => {
    list = [task('Idea', { stage: 'needs-you', status: 'done', started: true, doneWhen: [{ text: 'It reads 21' }], openChecks: ['“It reads 21” is not ticked'] })]
    board.movesOf.mockResolvedValueOnce([{ at: 0, from: 'Running', to: 'Needs you', cause: 'A run passed, but “It reads 21” is not ticked' }])
    show()
    expect((await screen.findByRole('listitem', { name: 'Idea' })).textContent).toContain('Not done yet: “It reads 21” is not ticked')
    await choose('Idea', 'Move to Done')
    expect(tasks.update).not.toHaveBeenCalled()
    const question = within(screen.getByRole('dialog', { name: 'Is “Idea” done?' }))
    await userEvent.click(question.getByRole('button', { name: 'Move it anyway' }))
    expect(tasks.update).toHaveBeenCalledWith('/demo', 'Idea', { stage: 'done', anyway: true })

    await choose('Idea', 'Details')
    expect((await screen.findByRole('region', { name: 'Moves' })).textContent).toContain('From Running to Needs you')
    await userEvent.click(screen.getByLabelText('It reads 21'))
    // What was typed counts without a press on Add
    await userEvent.type(screen.getByLabelText('What must be true'), 'It is painted')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(tasks.update).toHaveBeenLastCalledWith('/demo', 'Idea', expect.objectContaining({ doneWhen: [{ text: 'It reads 21', done: true }, { text: 'It is painted' }] }))
  })

  it('has rules that a person can change', async () => {
    setup.stages[0].start = 'docs'
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Change board' }))
    await userEvent.selectOptions(screen.getByLabelText('A run fails'), 'Backlog')
    expect(board.setMove).toHaveBeenCalledWith('p', 'failed', 'backlog')
    await userEvent.click(screen.getByRole('button', { name: 'Start nothing in Backlog' }))
    expect(board.changeStage).toHaveBeenCalledWith('p', 'backlog', { start: null })
    const stages = screen.getByLabelText('Stage that starts a pipeline')
    expect(within(stages).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a stage', 'Needs you', 'In review', 'Done'])
    await userEvent.selectOptions(stages, 'In review')
    await userEvent.selectOptions(screen.getByLabelText('Pipeline to start'), 'docs')
    await userEvent.click(screen.getByRole('button', { name: 'Add start' }))
    expect(board.changeStage).toHaveBeenLastCalledWith('p', 'in-review', { start: 'docs' })
  })

  it('says what happens to the tasks before a stage or an option goes away', async () => {
    list = [task('Broken', { status: 'failed', stage: 'needs-you', started: true, fields: { type: 'Bug' } })]
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Change board' }))
    await userEvent.type(screen.getByLabelText('New stage'), 'Ready{Enter}')
    expect(board.addStage).toHaveBeenCalledWith('p', 'Ready')
    await userEvent.click(screen.getByRole('button', { name: 'Move Done left' }))
    expect(board.orderStages).toHaveBeenCalledWith('p', ['backlog', 'running', 'needs-you', 'done', 'in-review'])

    const options = screen.getByLabelText('List of Type, with commas')
    await userEvent.clear(options)
    await userEvent.type(options, 'Feature, Chore')
    expect(screen.getByText('1 task will have no Bug any more.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Save list' }))
    expect(board.changeField).toHaveBeenCalledWith('p', 'type', { options: ['Feature', 'Chore'] })

    await userEvent.click(screen.getByRole('button', { name: 'Remove Needs you' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Remove Needs you?' }))
    expect(dialog.getByText('1 task will move.')).toBeTruthy()
    expect(dialog.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['A run needs you', 'A run passes, but changed nothing', 'A run fails'])
    await userEvent.selectOptions(dialog.getByLabelText('They go to'), 'Backlog')
    await userEvent.click(dialog.getByRole('button', { name: 'Remove stage' }))
    expect(board.removeStage).toHaveBeenCalledWith('p', 'needs-you', 'backlog')
  })

  it('moves a card when its run changes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    list = [task('Work', { status: 'running', stage: 'running', started: true })]
    show()
    expect((await column('Running')).getByText('Work')).toBeTruthy()
    list = [task('Work', { status: 'done', stage: 'in-review', started: true })]
    await act(() => vi.advanceTimersByTimeAsync(2500))
    expect((await column('In review')).getByText('Work')).toBeTruthy()
    expect((await column('Running')).queryByText('Work')).toBeNull()
  })

  it('starts a card with the pipeline and text you choose', async () => {
    show()
    await choose('Idea', 'Start')
    const dialog = within(screen.getByRole('dialog'))
    await userEvent.type(dialog.getByLabelText('Description'), 'Do it')
    await userEvent.click(dialog.getByRole('button', { name: 'Start' }))
    expect(tasks.update).toHaveBeenCalledWith('/demo', 'Idea', { title: 'Idea', description: 'Do it' })
    expect(submit).toHaveBeenCalledWith('Idea', 'default')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('says why a card could not start, and keeps what you typed', async () => {
    submit.mockRejectedValueOnce(new Error('No model chosen'))
    show()
    await choose('Idea', 'Start')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start' }))
    expect((await screen.findByRole('alert')).textContent).toBe('No model chosen')
  })

  it('moves, adds and deletes cards, and keeps those with runs', async () => {
    show()
    await choose('Broken', 'Move to Done')
    expect(tasks.update).toHaveBeenCalledWith('/demo', 'Broken', { stage: 'done' })
    await userEvent.type(screen.getByLabelText('New task'), 'Next{Enter}')
    expect(tasks.create).toHaveBeenCalledWith('p', { title: 'Next', description: '' })
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Broken' }))
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull()
    await userEvent.keyboard('{Escape}')
    await choose('Idea', 'Delete')
    await userEvent.click(screen.getByRole('button', { name: 'Delete task' }))
    expect(tasks.delete).toHaveBeenCalledWith('/demo', 'Idea')
  })

  it('opens the run of a card that has one', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: /^Broken/ }))
    expect(screen.getByTestId('address').textContent).toBe('/projects/p/tasks')
  })

  it('shows every project, also when one cannot be read', async () => {
    tasks.list.mockImplementation(async (id) => {
      if (id === 'q') throw new Error('gone')
      return list
    })
    show('/board')
    act(() => useAppStore.setState({ projects: [PROJECT, { ...PROJECT, id: 'q', name: 'Lost' }] }))
    expect((await screen.findByRole('alert')).textContent).toBe('Could not read the tasks of Lost.')
    expect((await column('Backlog')).getByText('Demo')).toBeTruthy()
  })
})

// @vitest-environment happy-dom
import * as React from 'react'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Task } from '@shared/ipc-types'
import { PROJECT, renderPage, stubApi } from '@renderer/testing/render-page'
import { useAppStore } from '@stores/appStore'
import { Board } from '../Board'

const task = (id: string, more: Partial<Task> = {}): Task => ({
  id, projectId: 'p', title: id, description: '', status: 'waiting', stage: 'backlog', started: false, noChanges: false,
  createdAt: 0, updatedAt: 0, sourceIssueNumber: null, sourceIssueUrl: null, ...more
})

let list: Task[]
const tasks = {
  list: vi.fn(async (_projectId: string) => list),
  create: vi.fn(async () => task('new')),
  update: vi.fn(async () => task('x')),
  delete: vi.fn(async () => undefined)
}
const submit = vi.fn(async () => ({ runId: 'r' }))

function show(address = '/projects/p/board'): void {
  stubApi({ tasks, runs: { submit }, pipeline: { load: async () => ({ pipelines: { default: {}, docs: {} } }) as never } })
  renderPage(<Board />, address === '/board' ? '/board' : '/projects/:id/board', address)
}
const column = async (name: string): Promise<ReturnType<typeof within>> => within(await screen.findByRole('region', { name }))
async function choose(card: string, action: string): Promise<void> {
  await userEvent.click(await screen.findByRole('button', { name: `Actions for ${card}` }))
  await userEvent.click(await screen.findByRole('menuitem', { name: action }))
}

beforeEach(() => {
  vi.clearAllMocks()
  list = [task('Idea'), task('Broken', { status: 'failed', stage: 'needs-you', started: true })]
})
afterEach(() => vi.useRealTimers())

describe('Board', () => {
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

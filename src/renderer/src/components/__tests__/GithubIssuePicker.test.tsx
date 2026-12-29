// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { GithubIssueFilter, GithubIssueSummary } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { GithubIssuePicker } from '../GithubIssuePicker'

const issue = (number: number, more: Partial<GithubIssueSummary> = {}): GithubIssueSummary => ({
  number, title: `Issue ${number}`, body: '', url: `https://github.com/o/r/issues/${number}`, labels: [], ...more
})
type List = (path: string, filter?: GithubIssueFilter) => Promise<GithubIssueSummary[]>

async function open(list: List): Promise<{ list: ReturnType<typeof vi.fn<List>>; picked: ReturnType<typeof vi.fn> }> {
  const listIssues = vi.fn(list)
  const picked = vi.fn()
  stubApi({ github: { listIssues, listLabels: async () => ['bug', 'design'] } })
  renderPage(<GithubIssuePicker projectPath="/demo" onIssueSelected={picked} />, '/', '/')
  await userEvent.click(screen.getByRole('button', { name: 'From GitHub issue' }))
  return { list: listIssues, picked }
}

describe('Choosing a GitHub issue', () => {
  it('says so when there is none', async () => {
    await open(async () => [])
    expect(await screen.findByText('No open issues.')).toBeTruthy()
  })

  it('hands over the one that is clicked, and closes', async () => {
    const only = issue(42, { body: 'It flickers', labels: ['bug'] })
    const { picked } = await open(async () => [only])
    const row = await screen.findByTestId('github-issue-42')
    expect(row.textContent).toBe('#42 Issue 42bugIt flickers')
    await userEvent.click(row)
    expect(picked).toHaveBeenCalledWith(only)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('lists many', async () => {
    await open(async () => Array.from({ length: 50 }, (_, i) => issue(i + 1)))
    expect(within(await screen.findByRole('list', { name: 'Issues' })).getAllByRole('listitem')).toHaveLength(50)
  })

  it('says why they could not be read', async () => {
    await open(async () => { throw new Error("Error invoking remote method 'github:list-issues': GithubOutputError: GitHub is not connected.") })
    expect((await screen.findByRole('alert')).textContent).toBe('GitHub is not connected.')
  })

  it('searches by text once the typing pauses, and by label', async () => {
    const { list } = await open(async (_path, filter) => (filter?.text === 'crash' ? [issue(3)] : filter?.label === 'bug' ? [] : [issue(1), issue(2)]))
    await screen.findByTestId('github-issue-1')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search issues' }), 'crash')
    expect(await screen.findByTestId('github-issue-3')).toBeTruthy()
    expect(screen.queryByTestId('github-issue-1')).toBeNull()
    expect(list.mock.calls.map(([, filter]) => filter?.text)).toEqual(['', 'crash'])

    await userEvent.clear(screen.getByRole('searchbox'))
    await userEvent.click(screen.getByRole('combobox', { name: 'Label' }))
    await userEvent.click(await screen.findByRole('option', { name: 'bug' }))
    expect(await screen.findByText('No open issue matches.')).toBeTruthy()
    expect(list).toHaveBeenLastCalledWith('/demo', { text: '', label: 'bug' })
  })

  it('does not show an old answer that comes late', async () => {
    let answerFirst = (_: GithubIssueSummary[]): void => undefined
    const first = new Promise<GithubIssueSummary[]>((resolve) => (answerFirst = resolve))
    await open((_path, filter) => (filter?.text === '' ? first : Promise.resolve([issue(3)])))
    await userEvent.type(screen.getByRole('searchbox'), 'x')
    await screen.findByTestId('github-issue-3')
    answerFirst([issue(1)])
    await first
    expect(screen.queryByTestId('github-issue-1')).toBeNull()
  })
})

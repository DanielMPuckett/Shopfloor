// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GithubPullRequestFile, GithubReviewComment, PostReviewCommentParams } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { readPatch } from '../patch'
import { PullRequestDiff } from '../PullRequestDiff'

const PATCH = '@@ -3,3 +3,4 @@ function hello\n start\n-old\n+new\n+more\n end\n\\ No newline at end of file'
const file = (filename: string, patch: string | null = PATCH): GithubPullRequestFile => ({ filename, patch, status: 'modified', additions: 2, deletions: 1, changes: 3 })
const comment = (more: Partial<GithubReviewComment>): GithubReviewComment => ({
  id: 1, replyTo: null, path: 'a.ts', line: 4, side: 'RIGHT', startLine: null, body: 'Why?', author: 'dana', createdAt: Date.now(), url: '', ...more
})

function open(comments: GithubReviewComment[], post = vi.fn<(path: string, pr: number, params: PostReviewCommentParams) => Promise<GithubReviewComment>>(), headSha = 'v1'): typeof post {
  stubApi({ github: { listReviewComments: async () => comments, postReviewComment: post } })
  renderPage(<PullRequestDiff projectPath="/demo" pullRequest={{ number: 7, headSha }} files={[file('a.ts'), file('logo.png', null)]} />, '/', '/')
  return post
}
afterEach(() => localStorage.clear())

const code = (): HTMLElement => screen.getByRole('region', { name: 'a.ts' })

it('a patch gives every line its numbers', () => {
  expect(readPatch(PATCH)[0].lines.map((l) => [l.type, l.before, l.after, l.text])).toEqual([
    ['same', 3, 3, 'start'], ['remove', 4, null, 'old'], ['add', null, 4, 'new'], ['add', null, 5, 'more'], ['same', 5, 6, 'end']
  ])
})

describe('The changes of a pull request', () => {
  it('show comments with their replies beside the code, and older ones apart', async () => {
    open([
      comment({}),
      comment({ id: 2, replyTo: 1, body: 'Because.', author: 'kim' }),
      comment({ id: 3, line: 6, startLine: 4, body: 'All of this' }),
      comment({ id: 4, line: null, body: 'Out of date' }),
      comment({ id: 5, path: 'gone.ts', body: 'Other file' })
    ])
    expect((await within(code()).findByText('Why?')).closest('ul')?.textContent).toContain('Because.')
    expect(within(code()).getByText('Lines 4 to 6')).toBeTruthy()
    expect(within(code()).getByText('2 comments', { exact: false })).toBeTruthy()
    const older = screen.getByRole('heading', { name: 'On code that has changed since' }).parentElement
    expect(older?.textContent).toMatch(/a\.ts.*Out of date.*gone\.ts.*Other file/)
    expect(screen.getByText('GitHub shows no text for this file.')).toBeTruthy()
  })

  it('take a comment on a line', async () => {
    const post = open([], vi.fn(async () => comment({ id: 9, line: 4, side: 'LEFT', body: 'Keep this' })))
    await userEvent.click(screen.getByRole('button', { name: 'Comment on removed line 4' }))
    const text = screen.getByRole('textbox', { name: 'Comment on removed line 4' })
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true)
    await userEvent.type(text, 'Keep this')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await within(code()).findByText('Keep this')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(post).toHaveBeenCalledWith('/demo', 7, { place: { path: 'a.ts', line: 4, side: 'LEFT', commitSha: 'v1' }, body: 'Keep this' })
    expect(localStorage.length).toBe(0)
  })

  it('take a reply', async () => {
    const post = open([comment({})], vi.fn(async () => comment({ id: 2, replyTo: 1, body: 'Because.' })))
    await userEvent.click(await screen.findByRole('button', { name: 'Reply' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Reply to dana' }), 'Because.')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Because.')).toBeTruthy()
    expect(post).toHaveBeenCalledWith('/demo', 7, { place: { replyTo: 1 }, body: 'Because.' })
  })

  it('keep a comment that was not sent, also after leaving, and send it again', async () => {
    const post = open([], vi.fn(async () => { throw new Error('No connection') }))
    await userEvent.click(screen.getByRole('button', { name: 'Comment on line 5' }))
    await userEvent.type(screen.getByRole('textbox'), 'Too much')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Not sent. No connection')

    document.body.replaceChildren()
    open([], post)
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'Too much')
    post.mockResolvedValueOnce(comment({ id: 9, line: 5, body: 'Too much' }))
    await userEvent.click(screen.getByRole('button', { name: 'Send again' }))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(screen.getByText('Too much')).toBeTruthy()
  })

  it('still have the comment that was being written after a push, for the code it was about', () => {
    localStorage.setItem('review-comments:/demo:7', JSON.stringify({ x: { place: { path: 'a.ts', line: 5, side: 'RIGHT', commitSha: 'v1' }, body: 'Hm' } }))
    open([], undefined, 'v2')
    expect(within(code()).queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Comment on a.ts, line 5' })).toHaveProperty('value', 'Hm')
  })
})

// @vitest-environment happy-dom
import * as React from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { DimensionGradeHistory, ImprovementNotification } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { GradeHistory } from '../GradeHistory'
import { Metrics } from '../Metrics'

const dismiss = vi.fn(async () => undefined)

function open(getHistory: () => Promise<DimensionGradeHistory[]>, notifications: ImprovementNotification[] = []): void {
  stubApi({
    grading: { getHistory },
    improvement: {
      listNotifications: async () => notifications,
      dismissNotification: dismiss,
      onNotificationCreated: () => () => undefined
    },
    rewriteSkillProposals: { list: async () => [], onCreated: () => () => undefined }
  })
  renderPage(<GradeHistory />, '/projects/:id/improvement', '/projects/p/improvement')
}

describe('Grade history', () => {
  it('says so when nothing is graded yet, and leads to where that is done', async () => {
    open(async () => [])
    expect(await screen.findByTestId('grade-history-empty')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Project settings' }))
    expect(screen.getByTestId('address').textContent).toBe('/projects/p/settings')
  })

  it('shows the trend of each dimension', async () => {
    open(async () => [
      {
        dimension: 'tests',
        points: [
          { runId: '1', grade: 'C', createdAt: 1 },
          { runId: '2', grade: 'A', createdAt: 2, overrideCount: 1 }
        ]
      },
      { dimension: 'security', points: [{ runId: '2', grade: 'B', createdAt: 2, overrideCount: 1 }] }
    ])
    expect(await screen.findByLabelText('Grade trend, most recent: A')).toBeTruthy()
    expect(screen.getByText('Only one graded run so far')).toBeTruthy()
    expect(screen.getByText('1 rule override across graded runs')).toBeTruthy()
    expect(screen.queryByTestId('grade-history-empty')).toBeNull()
  })

  it('says why the grades could not be read, not that there are none', async () => {
    open(async () => {
      throw new Error('disk is gone')
    })
    expect(await screen.findByText('disk is gone')).toBeTruthy()
    expect(screen.queryByTestId('grade-history-empty')).toBeNull()
  })

  it('dismisses a suggestion', async () => {
    const suggestion = { id: 'n', dimension: 'tests', grade: 'D', suggestedAction: 'Write more tests' } as ImprovementNotification
    open(async () => [], [suggestion])
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Write more tests')).toBeNull()
    expect(dismiss).toHaveBeenCalledWith('/demo', 'n')
  })
})

it('Metrics leads to the grade history', async () => {
  stubApi({ pipeline: { load: async () => { throw new Error('no file') } } })
  renderPage(<Metrics />, '/projects/:id/metrics', '/projects/p/metrics')
  await userEvent.click(screen.getByRole('button', { name: 'Grade history' }))
  expect(screen.getByTestId('address').textContent).toBe('/projects/p/improvement')
})

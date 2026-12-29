// @vitest-environment happy-dom
import * as React from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { TechDebt as TechDebtData } from '@shared/ipc-types'
import { ProjectBar } from '@components/ProjectBar'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { TechDebt } from '../TechDebt'

const problem = { file: 'src/a.ts', rule: 'semi', severity: 'error' as const, line: 4, count: 3, message: 'Missing semicolon', since: 0 }
const check = (errors: number, failures: TechDebtData['checks'][number]['failures'] = []): TechDebtData['checks'][number] => ({ at: Date.now(), errors, warnings: 0, failures })

function open(debt: Partial<TechDebtData>, run = vi.fn()): typeof run {
  stubApi({ techDebt: { get: async () => ({ canCheck: true, problems: [], checks: [], ...debt }), check: run } })
  renderPage(<TechDebt />, '/projects/:id/tech-debt', '/projects/p/tech-debt')
  return run
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe(): void {} unobserve(): void {} disconnect(): void {} }
})

describe('Tech debt', () => {
  it('lists the problems and the trend', async () => {
    open({ problems: [problem], checks: [check(5), check(0, [{ command: 'eslint .', reason: 'Oops' }]), check(3)] })
    expect(await screen.findByText('Missing semicolon')).toBeTruthy()
    expect(screen.getByText('src/a.ts:4')).toBeTruthy()
    const trend = screen.getByRole('table', { name: 'Problems at each check' })
    expect([...trend.querySelectorAll('td:last-child')].map((cell) => cell.textContent)).toEqual(['5 errors, 0 warnings', 'Failed', '3 errors, 0 warnings'])
    expect(screen.queryByText('Check failed')).toBeNull()
  })

  it('shows a check that could not run as failed, not as clean', async () => {
    open({ checks: [check(0, [{ command: 'npx eslint .', reason: 'No configuration found' }])] })
    expect(await screen.findByText('Check failed')).toBeTruthy()
    expect(screen.getByText('npx eslint .')).toBeTruthy()
    expect(screen.getByText('No configuration found')).toBeTruthy()
    expect(screen.queryByText('No problems found.')).toBeNull()
  })

  it('checks now, and says when that goes wrong', async () => {
    const run = open({}, vi.fn(async () => ({ canCheck: true, problems: [], checks: [check(0)] })))
    expect(await screen.findByText('Not checked yet.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Check now' }))
    expect(await screen.findByText('No problems found.')).toBeTruthy()
    expect(run).toHaveBeenCalledWith('/demo')
    run.mockRejectedValueOnce(new Error('No disk'))
    await userEvent.click(screen.getByRole('button', { name: 'Check now' }))
    expect((await screen.findByRole('alert')).textContent).toBe('No disk')
  })

  it('has nothing to check in a project without code', async () => {
    open({ canCheck: false })
    expect(await screen.findByText(/has no JavaScript/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Check now' })).toHaveProperty('disabled', true)
  })
})

it('is one of the project’s tabs', async () => {
  stubApi({})
  renderPage(<ProjectBar projectId="p" />, '/projects/:id/board', '/projects/p/board')
  await userEvent.click(screen.getByRole('button', { name: 'Tech debt' }))
  expect(screen.getByTestId('address').textContent).toBe('/projects/p/tech-debt')
})

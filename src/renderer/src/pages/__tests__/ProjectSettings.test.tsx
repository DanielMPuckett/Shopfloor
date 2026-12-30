// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ProjectBar } from '@components/ProjectBar'
import { renderPage, stubApi, type ApiStub } from '@renderer/testing/render-page'
import { ProjectSettings } from '../ProjectSettings'

const api = {
  authorizedTargets: { get: vi.fn(async () => ({ list: null, refused: [] })) },
  toolServers: { list: vi.fn(async () => ({})) },
  techDebt: {
    getTooling: vi.fn(async () => ({ tools: [{ language: 'typescript', command: 'eslint .' }] })),
    saveTooling: vi.fn(async () => undefined)
  },
  runs: { getLimit: vi.fn(async () => 2), setLimit: vi.fn(async () => undefined) },
  grading: {
    getLatest: vi.fn(async () => null),
    runNow: vi.fn(async () => [{ dimension: 'tests', grade: 'B', rationale: 'Most of it is covered.' }])
  }
}

function open(overrides: ApiStub = {}): void {
  stubApi({ ...api, ...overrides } as ApiStub)
  renderPage(<ProjectSettings />, '/projects/:id/settings', '/projects/p/settings')
}

describe('Project settings', () => {
  it('shows the detected language with its command, and saves a change', async () => {
    open()
    const command = await screen.findByLabelText('Command for typescript')
    expect(command).toHaveProperty('value', 'eslint .')
    await userEvent.clear(command)
    await userEvent.type(command, 'npx biome')
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[0])
    expect(api.techDebt.saveTooling).toHaveBeenCalledWith('/demo', { tools: [{ language: 'typescript', command: 'npx biome' }] })
  })

  it('says so when there is no language and no grade yet', async () => {
    open({ techDebt: { getTooling: async () => ({ tools: [] }) } })
    expect(await screen.findByText('No supported languages detected in this project.')).toBeTruthy()
    expect(await screen.findByText('No grades yet for this project.')).toBeTruthy()
  })

  it('grades the latest run', async () => {
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Run improvement now' }))
    expect(await screen.findByText('Most of it is covered.')).toBeTruthy()
    expect(api.grading.runNow).toHaveBeenCalledWith('/demo')
  })

  it('says why grading or reading failed', async () => {
    const refuse = async (): Promise<never> => {
      throw new Error("Error invoking remote method 'x': Error: No run to grade.")
    }
    open({ grading: { getLatest: async () => null, runNow: refuse }, runs: { getLimit: refuse } })
    await userEvent.click(await screen.findByRole('button', { name: 'Run improvement now' }))
    await waitFor(() => expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['No run to grade.', 'No run to grade.']))
  })

  it('leads to the grade history', async () => {
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'Grade history' }))
    expect(screen.getByTestId('address').textContent).toBe('/projects/p/improvement')
  })
})

it('the project’s menu leads to its settings', async () => {
  stubApi({})
  renderPage(<ProjectBar projectId="p" />, '/projects/:id/tasks', '/projects/p/tasks')
  await userEvent.click(screen.getByRole('button', { name: 'Demo' }))
  await userEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Project settings' }))
  expect(screen.getByTestId('address').textContent).toBe('/projects/p/settings')
})

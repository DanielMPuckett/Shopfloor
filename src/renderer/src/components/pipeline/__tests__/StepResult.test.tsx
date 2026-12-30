// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import type { AttachedItem, Task, WaveStep } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { StepResult } from '../StepResult'

const step = {
  id: 's', runId: 'r', stepName: 'check', status: 'failed',
  items: [{ type: 'circuit', name: 'Station' }, { type: 'text', name: 'text' }]
} as unknown as WaveStep
const attached = (id: string, runId: string): AttachedItem => ({ id, type: 'circuit', name: 'Station', from: { tool: 'Schematic editor', madeBy: 'the pipeline', at: '2026-01-01T00:00:00Z', runId, step: 'check' } })

it('opens what this run returned in the tool that shows it', async () => {
  const task = { id: 't', items: [attached('older', 'before'), attached('mine', 'r')] } as unknown as Task
  stubApi({ tasks: { list: async () => [task] } })
  renderPage(<StepResult step={step} projectId="p" taskId="t" />, '/projects/:id/pipeline', '/projects/p/pipeline')

  await userEvent.click(await screen.findByRole('button', { name: /Station/ }))
  await waitFor(() => expect(screen.getByTestId('address').textContent).toBe('/projects/p/tools/schematic-editor'))
})

it('only names what is not attached to the task', async () => {
  stubApi({ tasks: { list: async () => [{ id: 't', items: [attached('older', 'before')] } as unknown as Task] } })
  renderPage(<StepResult step={step} projectId="p" taskId="t" />, '/projects/:id/pipeline', '/projects/p/pipeline')
  expect(await screen.findByText('Station')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Station/ })).toBeNull()
})

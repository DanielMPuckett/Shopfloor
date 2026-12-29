// @vitest-environment happy-dom
import * as React from 'react'
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExerciseResult, RunExercise } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { Exercise } from '../Exercise'
import { Exercises } from '../Exercises'

const EXERCISE: RunExercise = {
  id: 'e', runId: 'r', projectId: 'p', title: 'Add two numbers', change: 'a + b', startingCode: 'start', hasCheck: true, xp: 100, completed: false, createdAt: 0
}
const exercises = {
  open: vi.fn(async () => EXERCISE),
  submit: vi.fn(async (): Promise<ExerciseResult> => ({ passed: true, output: '' })),
  list: vi.fn(async () => [EXERCISE, { ...EXERCISE, id: 'x', title: 'Old', projectId: 'gone', completed: true }])
}
function show(): void {
  stubApi({ exercises })
  renderPage(<Exercise />, '/projects/:id/runs/:runId/exercise', '/projects/p/runs/r/exercise')
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('Exercise', () => {
  it('says what is wrong until the code passes', async () => {
    exercises.submit.mockResolvedValueOnce({ passed: false, output: '1 and 2 should give 3' })
    show()
    await userEvent.type(await screen.findByLabelText('Your code'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(exercises.submit).toHaveBeenCalledWith('e', 'start!')
    expect(await screen.findByText('1 and 2 should give 3')).toBeTruthy()
    expect(screen.queryByText('Done')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText('Done')).toBeTruthy()
  })

  it('keeps what you typed when you leave', async () => {
    show()
    await userEvent.type(await screen.findByLabelText('Your code'), '!')
    cleanup()
    show()
    expect(await screen.findByDisplayValue('start!')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Start over' }))
    expect(screen.getByDisplayValue('start')).toBeTruthy()
  })

  it('can be tried again when it could not be written', async () => {
    exercises.open.mockRejectedValueOnce(new Error('ollama/m is not available.'))
    show()
    expect((await screen.findByRole('alert')).textContent).toBe('ollama/m is not available.')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Add two numbers')).toBeTruthy()
  })
})

it('Exercises opens one again, unless its project was removed', async () => {
  stubApi({ exercises })
  renderPage(<Exercises />, '/exercises', '/exercises')
  expect((await screen.findByRole<HTMLButtonElement>('button', { name: /Old/ })).disabled).toBe(true)
  await userEvent.click(screen.getByRole('button', { name: /Add two numbers/ }))
  expect(screen.getByTestId('address').textContent).toBe('/projects/p/runs/r/exercise')
})

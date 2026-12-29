// @vitest-environment happy-dom
import * as React from 'react'
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import type { AuthorizedTargetsInput, AuthorizedTargetsState } from '@shared/authorized-targets'
import { AuthorizedTargetsSection } from '../AuthorizedTargets'

function open(state: AuthorizedTargetsState, save = vi.fn()): typeof save {
  stubApi({ authorizedTargets: { get: async () => state, save } })
  renderPage(<AuthorizedTargetsSection projectId="p" />, '/', '/')
  return save
}

it('saves what the person fills in, and shows where the names lead', async () => {
  const save = open(
    { list: null, refused: [] },
    vi.fn(async (_id: string, input: AuthorizedTargetsInput) => ({ ...input, targets: [{ target: 'shop.example.com', addresses: ['203.0.113.5'] }], except: [], savedAt: '' }))
  )
  const button = await screen.findByRole('button', { name: 'Save targets' })
  expect(button).toHaveProperty('disabled', true)
  await userEvent.type(screen.getByLabelText('Permission from'), 'Ada')
  fireEvent.change(screen.getByLabelText('First day'), { target: { value: '2026-01-01' } })
  fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-01-31' } })
  await userEvent.type(screen.getByLabelText('Targets'), 'Shop.example.com')
  await userEvent.click(button)
  expect(save).toHaveBeenCalledWith('p', { permission: 'Ada', from: '2026-01-01', to: '2026-01-31', targets: ['Shop.example.com'], except: [''], rules: '' })
  expect(within(await screen.findByRole('list', { name: 'Where the names lead' })).getByText('203.0.113.5')).toBeTruthy()
  expect(screen.getByLabelText('Targets')).toHaveProperty('value', 'shop.example.com')
})

it('shows refused attempts, and why saving failed', async () => {
  const list = { permission: 'Ada', from: '2026-01-01', to: '2026-01-31', targets: [{ target: '192.0.2.1' }], except: [], rules: '', savedAt: '' }
  open(
    { list, refused: [{ at: '2026-01-02T10:00:00Z', tool: 'Probe', action: 'Scan', target: '192.0.2.2', reason: 'Not on the list.', pipeline: 'nightly' }] },
    vi.fn(async () => Promise.reject(new Error("Error invoking remote method 'x': Error: Name at least one target.")))
  )
  const attempts = await screen.findByRole('list', { name: 'Refused attempts' })
  expect(attempts.textContent).toContain('192.0.2.2Not on the list.Probe, Scan · nightly pipeline')
  await userEvent.click(screen.getByRole('button', { name: 'Save targets' }))
  expect((await screen.findByRole('alert')).textContent).toBe('Name at least one target.')
})

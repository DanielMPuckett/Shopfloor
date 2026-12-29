// @vitest-environment happy-dom
import * as React from 'react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { Settings } from '../Settings'

vi.mock('@components/settings/ProviderSettings', () => ({ ProviderSettings: () => null }))
vi.mock('virtual:licenses', () => ({
  default: [
    { name: 'left-pad', version: '1.3.0', license: 'MIT', text: 'Copyright someone' },
    { name: 'bare', version: '2.0.0', license: 'ISC', text: '' }
  ]
}))

const open = vi.fn()
vi.stubGlobal('open', open)

beforeEach(() => {
  open.mockClear()
  stubApi({
    app: { getVersion: async () => '1.2.3', getSystem: async () => 'Ubuntu 24.04, x64' },
    updater: { onDownloaded: () => () => undefined }
  })
  renderPage(<Settings />, '/settings', '/settings?section=about')
})

it('shows the licenses of the software inside', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Licenses' }))
  const [first, second] = within(await screen.findByRole('list', { name: 'Packages' })).getAllByRole('listitem')
  expect(first.textContent).toContain('left-pad 1.3.0, MIT')
  expect(first.textContent).toContain('Copyright someone')
  expect(second.textContent).toContain('Its license is ISC')
})

it('says that this is a preview, and what works', async () => {
  expect(await screen.findByRole('heading', { name: 'Shopfloor 1.2.3, an early preview' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'What works' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Not there yet' })).toBeTruthy()
})

it('shows the text of a problem report, and opens it on GitHub only when asked', async () => {
  await screen.findByText(/1\.2\.3/)
  await userEvent.click(screen.getByRole('button', { name: 'Report a problem' }))
  const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Open on GitHub' })
  expect(send.disabled).toBe(true)
  await userEvent.type(screen.getByLabelText(/What went wrong/), 'It stops & waits')
  await userEvent.type(screen.getByLabelText(/What you did/), 'I ran a task')
  const text = 'I ran a task\n\nShopfloor 1.2.3\nUbuntu 24.04, x64'
  expect(within(screen.getByRole('region', { name: 'What the issue will say' })).getByText(/I ran a task/).textContent).toBe(text)
  expect(open).not.toHaveBeenCalled()
  await userEvent.click(send)
  const url = new URL(open.mock.calls[0][0] as string)
  expect(`${url.origin}${url.pathname}`).toBe('https://github.com/DanielMPuckett/Shopfloor/issues/new')
  expect([url.searchParams.get('title'), url.searchParams.get('body')]).toEqual(['It stops & waits', text])
})

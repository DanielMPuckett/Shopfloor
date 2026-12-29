// @vitest-environment happy-dom
import * as React from 'react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { Settings } from '../Settings'

vi.mock('@components/settings/ProviderSettings', () => ({ ProviderSettings: () => null }))
vi.mock('virtual:licenses', () => ({
  default: [
    { name: 'left-pad', version: '1.3.0', license: 'MIT', text: 'Copyright someone' },
    { name: 'bare', version: '2.0.0', license: 'ISC', text: '' }
  ]
}))

it('shows the licenses of the software inside', async () => {
  stubApi({ app: { getVersion: async () => '1.2.3' }, updater: { onDownloaded: () => () => undefined } })
  renderPage(<Settings />, '/settings', '/settings')
  await userEvent.click(screen.getByRole('button', { name: 'About' }))
  await userEvent.click(screen.getByRole('button', { name: 'Licenses' }))
  const [first, second] = within(await screen.findByRole('list', { name: 'Packages' })).getAllByRole('listitem')
  expect(first.textContent).toContain('left-pad 1.3.0, MIT')
  expect(first.textContent).toContain('Copyright someone')
  expect(second.textContent).toContain('Its license is ISC')
})

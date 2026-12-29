// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { ToolLibraryPage } from '../ToolLibraryPage'

it('shows the library of the project in use, and leads back', async () => {
  const list = vi.fn(async () => ({ entries: [], problems: [] }))
  stubApi({ toolLibrary: { list } })
  renderPage(<ToolLibraryPage />, '/library/:kind', '/library/part')
  await waitFor(() => expect(list).toHaveBeenCalledWith('part', 'p'))
  await userEvent.click(screen.getByRole('button', { name: 'Back to Library' }))
  expect(screen.getByTestId('address').textContent).toBe('/library')
})

it('says so when there is no such library', () => {
  renderPage(<ToolLibraryPage />, '/library/:kind', '/library/toString')
  expect(screen.getByText('There is no such library.')).toBeTruthy()
})

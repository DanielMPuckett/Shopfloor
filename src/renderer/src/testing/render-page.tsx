import * as React from 'react'
import { cleanup, render, type RenderResult } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach } from 'vitest'
import type { Project } from '@shared/ipc-types'
import { useAppStore } from '@stores/appStore'

// For component tests. They need a page, so a test file that uses this starts
// with: // @vitest-environment happy-dom

type Api = Window['shopfloor']
/** The parts of the preload bridge that a test needs. */
export type ApiStub = { [K in keyof Api]?: Partial<Api[K]> }

export const PROJECT: Project = { id: 'p', name: 'Demo', path: '/demo', createdAt: 0, updatedAt: 0 }

afterEach(cleanup)

export function stubApi(api: ApiStub): void {
  window.shopfloor = api as Api
}

function Address(): React.JSX.Element {
  return <output data-testid="address">{useLocation().pathname}</output>
}

/** Shows one page of the app at `address`. Every other address only shows itself, in "address". */
export function renderPage(page: React.ReactElement, route: string, address: string): RenderResult {
  useAppStore.setState({ projects: [PROJECT] })
  return render(
    <MemoryRouter initialEntries={[address]}>
      <Address />
      <Routes>
        <Route path={route} element={page} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>
  )
}

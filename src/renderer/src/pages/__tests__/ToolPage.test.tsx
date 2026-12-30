// @vitest-environment happy-dom
import * as React from 'react'
import { screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILT_TOOLS, UNFINISHED_TOOLS, type ToolInfo } from '@shared/tools'
import { PROJECT, renderPage, stubApi } from '@renderer/testing/render-page'
import { sendTo, WORK_BOARD, type SentItem } from '@renderer/lib/send-to'
import { TOOL_SCREENS, type ToolScreenProps } from '@components/tools/screens'
import { useAppStore } from '@stores/appStore'
import { ToolPage } from '../ToolPage'

const Draw = ({ opened }: ToolScreenProps): React.JSX.Element => <p>{opened != null ? `${opened.item.type} ${opened.name}` : 'empty'}</p>
const from = { tool: 'A', madeBy: 'you', at: '2026-01-01T00:00:00Z' }
const getItem = vi.fn()
const attachItem = vi.fn(async () => ({ taskId: 'new', itemId: 'x' }))
const show = (search = ''): unknown => renderPage(<ToolPage screens={{ draw: Draw }} />, '/projects/:id/tools/:toolId', `/projects/p/tools/draw${search}`)

beforeEach(() => {
  vi.clearAllMocks()
  stubApi({ tasks: { getItem, attachItem } })
})

describe('a tool’s screen', () => {
  it('exists for every built tool', () => {
    expect(BUILT_TOOLS.map((t) => t.id).filter((id) => id !== WORK_BOARD && !UNFINISHED_TOOLS.includes(id) && !Object.hasOwn(TOOL_SCREENS, id))).toEqual([])
  })

  it('opens empty, or with the attached item that was sent', async () => {
    show()
    expect(await screen.findByText('empty')).toBeTruthy()
    getItem.mockResolvedValue({ name: 'Sensor', item: { type: 'circuit', value: {} }, from })
    show('?task=t&item=i')
    expect(await screen.findByText('circuit Sensor')).toBeTruthy()
    expect(getItem).toHaveBeenCalledWith('p', 't', 'i')
  })

  it('opens with an item straight from another tool', async () => {
    useAppStore.setState({ projects: [PROJECT] })
    const sent: SentItem = { name: 'Sensor', type: 'circuit', item: { type: 'circuit', value: {} }, from }
    render(
      <MemoryRouter initialEntries={[{ pathname: '/projects/p/tools/draw', state: { sent } }]}>
        <Routes>
          <Route path="/projects/:id/tools/:toolId" element={<ToolPage screens={{ draw: Draw }} />} />
        </Routes>
      </MemoryRouter>
    )
    expect(await screen.findByText('circuit Sensor')).toBeTruthy()
  })

  it('says so when the item is gone', async () => {
    getItem.mockResolvedValue(null)
    show('?task=t&item=i')
    expect((await screen.findByRole('alert')).textContent).toContain('no longer attached')
  })
})

describe('Send to', () => {
  const draw: ToolInfo = { id: 'draw', name: 'Draw', accepts: ['circuit'] }
  const attached = (type: string): SentItem => ({ name: 'S', type, taskId: 't', itemId: 'a/b' })
  const loose = (type: string): SentItem => ({ name: 'S', type, item: { type, value: {} }, from })

  it('gives a tool the item it can open', async () => {
    expect(await sendTo('p', attached('circuit'), draw)).toEqual({ to: '/projects/p/tools/draw?task=t&item=a%2Fb' })
    const sent = loose('circuit')
    expect(await sendTo('p', sent, draw)).toEqual({ to: '/projects/p/tools/draw', state: { sent } })
    expect(attachItem).not.toHaveBeenCalled()
  })

  it('gives any other tool a task with the item attached', async () => {
    expect(await sendTo('p', attached('capture'), draw)).toEqual({ to: '/projects/p/tools/draw?task=t' })
    expect(attachItem).not.toHaveBeenCalled()
    expect(await sendTo('p', loose('capture'), draw)).toEqual({ to: '/projects/p/tools/draw?task=new' })
  })
})

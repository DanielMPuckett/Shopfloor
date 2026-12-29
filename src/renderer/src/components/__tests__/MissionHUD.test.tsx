// @vitest-environment happy-dom
import * as React from 'react'
import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AgentMessage, WaveStep } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { MissionHUD } from '../MissionHUD'

const message = (id: string, more: Partial<AgentMessage> = {}): AgentMessage => ({
  id, runId: 'r', stepName: 'look', role: 'tool', type: 'tool-result', content: `${id}. `, timestamp: 0, ...more
})
const PICTURE = 'data:image/png;base64,AAAA'
const STEP = { stepName: 'look', stepType: 'invoke-model', status: 'running', startedAt: 0 } as WaveStep

let stored: AgentMessage[]
let listeners: Map<string, Set<(event: unknown, payload: unknown) => void>>
const send = (channel: string, payload: unknown): void => act(() => listeners.get(channel)?.forEach((listener) => listener(null, payload)))

beforeEach(() => {
  stored = []
  listeners = new Map()
  window.electron = {
    ipcRenderer: {
      on: (channel: string, listener: (event: unknown, payload: unknown) => void) => {
        const all = listeners.get(channel) ?? new Set()
        listeners.set(channel, all.add(listener))
        return () => all.delete(listener)
      }
    }
  } as unknown as typeof window.electron
  stubApi({
    recommendations: { onReady: () => () => {} },
    ruleOverrides: { listForRun: async () => [] },
    waves: { getSteps: async () => [STEP] },
    runs: { getActivePauses: async () => [], getMessages: async () => stored },
    images: { read: async (path) => (path === '/kept/shot.png' ? PICTURE : Promise.reject(new Error('gone'))) }
  })
})

const show = (): ReturnType<typeof renderPage> => renderPage(<MissionHUD runId="r" projectPath="/demo" projectId="p" />, '/', '/')
const openLog = async (): Promise<void> => userEvent.click(await screen.findByRole('button', { name: 'Show log of look' }))

describe('what a step made', () => {
  it('is still there after leaving the page', async () => {
    const first = show()
    await screen.findByText('look')
    const shot = message('one', { images: [{ name: 'shot.png', filePath: '/kept/shot.png' }] })
    send('run:message', shot)
    await openLog()
    expect((await screen.findByRole<HTMLImageElement>('img', { name: 'shot.png' })).src).toBe(PICTURE)

    // The app keeps every message it announces.
    stored = [shot]
    first.unmount()
    show()
    await openLog()
    expect((await screen.findByRole<HTMLImageElement>('img', { name: 'shot.png' })).src).toBe(PICTURE)
    send('run:message', message('two'))
    expect(screen.getByText('one. two.')).toBeTruthy()
  })

  it('shows once when it arrives while the page reads what was before', async () => {
    let answer = (_: AgentMessage[]): void => undefined
    window.shopfloor.runs.getMessages = () => new Promise((resolve) => (answer = resolve))
    show()
    await screen.findByText('look')
    send('run:message', message('two'))
    send('run:message', message('three'))
    await act(async () => answer([message('one'), message('two')]))
    await openLog()
    expect(screen.getByText('one. two. three.')).toBeTruthy()
  })

  it('says so when an image was deleted', async () => {
    stored = [message('one', { images: [{ name: 'old.png', filePath: '/gone.png' }] })]
    show()
    await openLog()
    expect(await screen.findByText('old.png is no longer there')).toBeTruthy()
  })
})

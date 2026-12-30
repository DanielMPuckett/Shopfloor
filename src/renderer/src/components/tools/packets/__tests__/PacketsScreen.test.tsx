// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exampleCapture } from '@shared/capture/example'
import type { CapturesApi } from '@shared/captures'
import type { OpenedItem, Project } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { testCaptures } from '../testing'
import { PacketsScreen } from '../PacketsScreen'

const project = { id: 'p', name: 'Demo', path: '/demo' } as Project
const show = (opened: OpenedItem | null = null): unknown => renderPage(<PacketsScreen project={project} opened={opened} />, '/tool', '/tool')
const rows = (): string[] => screen.getAllByRole('row').slice(1).map((r) => r.textContent ?? '')
let api: CapturesApi

beforeEach(() => {
  api = testCaptures({ 'page.pcapng': exampleCapture(), 'broken.pcap': new TextEncoder().encode('no capture at all') })
  stubApi({ captures: { ...api, onProgress: () => () => undefined } })
})
afterEach(() => vi.restoreAllMocks())

describe('the Packet analyzer', () => {
  it('opens a capture, and shows who talked to whom', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: /^page\.pcapng/ }))
    await screen.findByText(/3 conversations failed\. 1 packet sent again\./)
    const [refused] = await screen.findAllByText('Refused')
    await waitFor(() => expect(rows()[0]).toContain('ARP'))

    // One conversation, and one packet of it
    await userEvent.click(refused)
    await waitFor(() => expect(rows()).toHaveLength(2))
    screen.getByRole('grid', { name: 'Packets' }).focus()
    await userEvent.keyboard('{End}')
    const details = await screen.findByRole('complementary', { name: 'Packet details' })
    await waitFor(() => expect(details.textContent).toContain('Refuses the connection'))
    expect(within(details).getByRole('button', { name: /^TCP/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('leads from a field to its bytes, and back', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: /^page\.pcapng/ }))
    const details = await screen.findByRole('complementary', { name: 'Packet details' })
    await userEvent.click(within(details).getByRole('button', { name: /^Ethernet/ }))
    await userEvent.click(within(details).getAllByRole('button', { name: /^To/ })[0])
    const bytes = screen.getByRole('region', { name: 'Bytes' })
    expect([...bytes.querySelectorAll('.bg-text')].map((e) => e.textContent).join('')).toMatch(/^ffffffffffff/)
    await userEvent.click(bytes.querySelector('[data-at="7"]') as Element)
    expect(within(details).getAllByRole('button', { name: /^From/ })[0].getAttribute('aria-pressed')).toBe('true')
  })

  it('says why a file can’t be opened, and keeps the list', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: /^broken\.pcap/ }))
    await screen.findByText(/This is not a capture/)
    screen.getByRole('list', { name: 'Captures' })
  })

  it('opens the capture that another tool sent', async () => {
    show({ name: 'Page', item: { type: 'capture', version: 1, value: { name: 'Page', kind: 'network', file: { path: 'page.pcapng' } } } })
    expect(await screen.findAllByText('Refused')).not.toHaveLength(0)
  })
})

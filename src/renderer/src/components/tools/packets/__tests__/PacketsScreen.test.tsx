// @vitest-environment happy-dom
import * as React from 'react'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exampleCapture } from '@shared/capture/example'
import type { CaptureProgress, CapturesApi } from '@shared/captures'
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
  it('takes what is typed right after a suggestion was chosen', async () => {
    // As on a slow computer, where the next letter comes before the next picture
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0)
    show()
    await userEvent.click(await screen.findByRole('button', { name: /^page\.pcapng/ }))
    const filter = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Filter packets' })
    await userEvent.type(filter, ' == 200')
    filter.setSelectionRange(0, 0)
    await userEvent.type(filter, 'http.resp', { initialSelectionStart: 0, initialSelectionEnd: 0 })
    await userEvent.click(await screen.findByRole('option', { name: /^http\.response\.code/ }))
    expect(filter.value).toBe('http.response.code == 200')
    expect(filter.selectionStart).toBe('http.response.code '.length)
  })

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

  it('records only after the person says that they may, and opens the recording', async () => {
    let progress: (p: CaptureProgress) => void = () => undefined
    let end: () => void = () => undefined
    const record = vi.fn(async (_project: string, id: string) => {
      await new Promise<void>((resolve) => (end = resolve))
      return api.open('p', id, { path: 'page.pcapng' })
    })
    const stopRecording = vi.fn(async () => end())
    stubApi({ captures: { ...api, record, stopRecording, onProgress: (to: typeof progress) => ((progress = to), () => undefined) } })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Record' }))
    const dialog = await screen.findByRole('dialog', { name: 'Record network traffic' })
    const start = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Record' })
    expect(start.disabled).toBe(true)
    await userEvent.type(within(dialog).getByLabelText('Only with this address'), '192.0.2.80')
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /This is my network/ }))
    await userEvent.click(start)
    await screen.findByText('Your system asks if Wi-Fi may be recorded')
    expect(record).toHaveBeenCalledWith('p', expect.any(String), { card: 'Wi-Fi', seconds: 3600, address: '192.0.2.80', mayRecord: true })
    act(() => progress({ id: record.mock.calls[0][1], done: 0, isRecording: true }))
    await screen.findByText('Recording from Wi-Fi, 0:00')
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(stopRecording).toHaveBeenCalled()
    await screen.findByText(/3 conversations failed/)
  })

  it('says what has to be installed before it can record', async () => {
    stubApi({ captures: { ...api, recordSetup: async () => ({ cards: [], missing: 'Install tcpdump.', asksPassword: false }), onProgress: () => () => undefined } })
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Record' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Install tcpdump.')
    expect(screen.queryByRole('checkbox')).toBeNull()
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

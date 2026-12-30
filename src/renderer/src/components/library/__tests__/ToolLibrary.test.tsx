// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_KINDS, type ForeignEntries, type LibraryEntry, type UsesFound } from '@shared/library/kinds'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { ToolLibrary } from '../ToolLibrary'

const value = { prefix: 'U', value: 'Analog', pins: [{ number: '1', name: 'Out', kind: 'output' }] }
const mine: LibraryEntry = { kind: 'part', id: 'soil-1', name: 'Soil sensor', version: 1, value, place: 'project' }
const draft: LibraryEntry = { ...mine, id: 'relay-1', name: 'Relay', draft: { madeBy: 'Claude' } }
const builtIn = LIBRARY_KINDS.part.builtIn.map((e): LibraryEntry => ({ ...e, kind: 'part', place: 'built-in' }))
const none: UsesFound = { text: 'version: 2\n', uses: [], unread: [] }
const used: UsesFound = { ...none, uses: [{ project: '/demo', file: 'door.circuit.yaml', version: 1, differs: 'version: 1\n' }, { project: '/demo', file: 'gate.circuit.yaml', version: 2 }] }

let entries: LibraryEntry[]
const api = {
  list: vi.fn(async () => ({ entries, problems: [{ file: '/demo/bad.yaml', problem: 'It has no name.' }] })),
  create: vi.fn(async (_p: unknown, place: 'project' | 'user', entry: object) => {
    const made = { ...mine, ...entry, id: 'new-1', place }
    entries = [...entries, made]
    return made
  }),
  change: vi.fn(async (_p: unknown, entry: LibraryEntry) => {
    const next = { ...entry, version: entry.version + 1 }
    entries = entries.map((e) => (e.id === entry.id ? next : e))
    return next
  }),
  approve: vi.fn(async (_p: unknown, { draft: _, ...entry }: LibraryEntry) => {
    entries = entries.map((e) => (e.id === entry.id ? entry : e))
    return entry
  }),
  copy: vi.fn(async () => mine),
  importFile: vi.fn(async (): Promise<ForeignEntries | null> => null),
  exportFile: vi.fn(async () => '/tmp/x.yaml'),
  findUses: vi.fn(async () => none),
  updateDesigns: vi.fn(async () => undefined),
  delete: vi.fn(async (): Promise<UsesFound | null> => null)
}
const click = async (name: string | RegExp, role = 'button'): Promise<void> => userEvent.click(await screen.findByRole(role, { name }))
const show = (): unknown => renderPage(<ToolLibrary kind="part" projectId="p" />, '/library', '/library')

beforeEach(() => {
  vi.clearAllMocks()
  api.findUses.mockResolvedValue(none)
  entries = [mine, draft, ...builtIn]
  stubApi({ toolLibrary: api })
})

describe('the library of a tool', () => {
  it('shows what the user made above what is built in, and finds by name and content', async () => {
    show()
    await screen.findByRole('button', { name: 'Soil sensor' })
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Needs your review', 'This project', 'Built in'])
    expect(screen.getByText(/bad.yaml: It has no name/)).toBeTruthy()
    await userEvent.type(screen.getByRole('searchbox'), '2n3904')
    expect(within(screen.getByRole('region', { name: 'Built in' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['NPN transistor'])
  })

  it('only lets a person copy or export what is built in', async () => {
    show()
    await click('LED')
    expect(screen.getByRole('img', { name: 'Symbol of LED' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    await click('Copy')
    await click('To all my projects', 'menuitem')
    expect(api.copy).toHaveBeenCalledWith('p', { kind: 'part', id: 'led', place: 'built-in' }, 'user')
    await click('Export')
    expect(api.exportFile).toHaveBeenCalledWith('p', { kind: 'part', id: 'soil-1', place: 'project' })
  })

  it('makes a new one, and says what is missing first', async () => {
    show()
    await click('New part')
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save part' })
    expect(save.disabled).toBe(true)
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'Buzzer')
    expect(screen.getByText(/at least one pin/)).toBeTruthy()
    await click('Add pin')
    await click('Add pin')
    await userEvent.clear(screen.getByRole('textbox', { name: 'Number of pin 2' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Number of pin 2' }), '1')
    expect(screen.getByText(/Two pins have the number 1/)).toBeTruthy()
    await click('Remove pin 2')
    await userEvent.click(save)
    expect(api.create).toHaveBeenCalledWith('p', 'project', { kind: 'part', name: 'Buzzer', value: { prefix: 'U', pins: [{ number: '1', name: '', kind: 'passive' }] } })
    expect(await screen.findByRole('heading', { name: 'Buzzer' })).toBeTruthy()
  })

  it('asks before it drops what was typed', async () => {
    show()
    await click('New part')
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), 'B')
    await click('Cancel')
    await click('Discard changes')
    expect(await screen.findByRole('button', { name: 'New part' })).toBeTruthy()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('shows what a change means for each design, and updates only the chosen ones', async () => {
    api.findUses.mockResolvedValue(used)
    show()
    await click('Soil sensor')
    const uses = within(await screen.findByRole('region', { name: 'Used in' }))
    expect(uses.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Demo: door.circuit.yamlKeeps version 1', 'Demo: gate.circuit.yamlUp to date'])
    await click('Edit')
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' 2')
    await click('Save part')
    const dialog = within(await screen.findByRole('dialog', { name: 'Use the new Soil sensor 2?' }))
    expect(dialog.getByRole('group', { name: 'Changes' }).textContent).toContain('version: 2')
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Update designs' }).disabled).toBe(true)
    await userEvent.click(dialog.getByRole('checkbox', { name: 'Demo: door.circuit.yaml' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Update 1 design' }))
    expect(api.updateDesigns).toHaveBeenCalledWith('p', { kind: 'part', id: 'soil-1', place: 'project' }, used.text, [used.uses[0]])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('has a person approve a draft first', async () => {
    show()
    await click('Relay')
    expect(screen.getByText(/Claude made this draft/)).toBeTruthy()
    await click('Approve')
    expect(api.approve).toHaveBeenCalledWith('p', draft)
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Needs your review' })).toBeNull())
  })

  it('says where it is used before it deletes', async () => {
    api.findUses.mockResolvedValue({ ...used, unread: [{ project: '/gone', problem: 'x' }] })
    show()
    await click('Soil sensor')
    await click('Delete')
    const dialog = within(await screen.findByRole('dialog', { name: 'Delete “Soil sensor”?' }))
    expect(dialog.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Demo: door.circuit.yaml', 'Demo: gate.circuit.yaml', '/gone: all designs'])
    await userEvent.click(dialog.getByRole('button', { name: 'Delete anyway' }))
    expect(api.delete).toHaveBeenCalledWith('p', { kind: 'part', id: 'soil-1', place: 'project' }, true)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('asks again when something began to use it meanwhile', async () => {
    api.delete.mockResolvedValueOnce(used)
    show()
    await click('Soil sensor')
    await click('Delete')
    await click('Delete', 'button')
    expect(await screen.findByRole('button', { name: 'Delete anyway' })).toBeTruthy()
  })

  it('lets a person choose from the library of another program', async () => {
    api.importFile.mockResolvedValue({ file: 'Sensors.kicad_sym', entries: ['BME280', 'BMP280', 'DHT22'].map((name) => ({ kind: 'part', name, value, leftOut: name === 'DHT22' ? ['Shapes in symbols'] : [] })) })
    show()
    await click('Import')
    await click('To this project', 'menuitem')
    const dialog = within(await screen.findByRole('dialog', { name: 'Add parts from Sensors.kicad_sym' }))
    await userEvent.click(dialog.getByRole('checkbox', { name: 'DHT22' }))
    expect(dialog.getByText('Not taken over: Shapes in symbols')).toBeTruthy()
    await userEvent.type(dialog.getByRole('searchbox'), '280')
    await userEvent.click(dialog.getByRole('checkbox', { name: 'All 2' }))
    await userEvent.click(dialog.getByRole('button', { name: 'Add 3 parts' }))
    await waitFor(() => expect(api.create.mock.calls.map(([, place, entry]) => [place, (entry as LibraryEntry).name])).toEqual([['project', 'BME280'], ['project', 'BMP280'], ['project', 'DHT22']]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('draws a symbol with the keyboard alone, and undoes it', async () => {
    show()
    await click('Soil sensor')
    await click('Edit')
    const drawing = screen.getByRole('application', { name: 'Symbol of Soil sensor' })
    drawing.focus()
    await userEvent.keyboard('p{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{Enter}')
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Number of pin 2' }).value).toBe('2')
    expect(within(screen.getByRole('group', { name: 'What is selected' })).getByText('Pin 2')).toBeTruthy()
    drawing.focus()
    await userEvent.keyboard('{Delete}')
    expect(screen.queryByRole('textbox', { name: 'Number of pin 2' })).toBeNull()
    await userEvent.keyboard('{Control>}z{/Control}')
    await userEvent.keyboard('b{ArrowRight}{Enter}{ArrowRight}{ArrowDown}{Enter}')
    await click('Save part')
    await waitFor(() => expect(api.change).toHaveBeenCalled())
    const saved = api.change.mock.calls[0][1].value as { pins: unknown[]; symbol: { pins: unknown[]; shapes: Array<{ kind: string }> } }
    expect([saved.pins.length, saved.symbol.pins.length, saved.symbol.shapes.map((s) => s.kind)]).toEqual([2, 2, ['box', 'box']])
  })
})

// @vitest-environment happy-dom
import * as React from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyDesign, type CircuitDesign } from '@shared/circuit/design'
import type { OpenedItem, Project } from '@shared/ipc-types'
import { LIBRARY_KINDS, type LibraryEntry } from '@shared/library/kinds'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { SchematicScreen } from '../SchematicScreen'

const FILE = 'circuits/lamp.circuit.yaml'
const project = { id: 'p', name: 'Demo', path: '/demo' } as Project
const builtIn = LIBRARY_KINDS.part.builtIn.map((e): LibraryEntry => ({ ...e, kind: 'part', place: 'built-in' }))

/** The file as it is on disk. */
let disk: { design: CircuitDesign; mark: string }
const schematics = {
  list: vi.fn(async () => [{ file: FILE, name: disk.design.name }]),
  open: vi.fn(async () => ({ file: FILE, ...disk })),
  mark: vi.fn(async () => disk.mark),
  save: vi.fn(async (_p: string, _f: string, design: CircuitDesign, seen?: string) => {
    if (seen != null && seen !== disk.mark) return null
    disk = { design, mark: `${disk.mark}+` }
    return disk.mark
  }),
  create: vi.fn(),
  importKicad: vi.fn(async () => null),
  exportFile: vi.fn(async () => null)
}
const click = async (name: string | RegExp): Promise<void> => userEvent.click(await screen.findByRole('button', { name }))
const refs = (): Array<string | undefined> => disk.design.sheets['main'].parts.map((p) => p.ref)
const show = (opened: OpenedItem | null = null): unknown => renderPage(<SchematicScreen project={project} opened={opened} />, '/tool', '/tool')

beforeEach(() => {
  vi.clearAllMocks()
  disk = { design: emptyDesign('Lamp'), mark: 'a' }
  stubApi({ schematics, toolLibrary: { list: async () => ({ entries: [...builtIn, { ...builtIn[0], id: 'relay', name: 'Relay', place: 'project', draft: { madeBy: 'Claude' } }], problems: [] }) } })
})

describe('the Schematic editor', () => {
  it('places parts with the keyboard, saves, and undoes', async () => {
    show()
    await click(/Lamp/)
    await click('Place Resistor')
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(refs()).toEqual(['R1']))
    await userEvent.clear(screen.getByLabelText('Value'))
    await userEvent.type(screen.getByLabelText('Value'), '47 kΩ')
    await waitFor(() => expect(disk.design.sheets['main'].parts[0].value).toBe('47 kΩ'))
    // What was typed is one step, after the step of clearing the field
    await click('Undo')
    await click('Undo')
    await waitFor(() => expect(refs()).toEqual([]))
    await click('Redo')
    await waitFor(() => expect(refs()).toEqual(['R1']))
  })

  it('offers no draft of an agent before a person looked at it', async () => {
    show()
    await click(/Lamp/)
    expect(await screen.findByRole('button', { name: 'Parts library, 1 to review' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Place Relay' })).toBeNull()
  })

  it('asks which version to keep when somebody else changed the file', async () => {
    show()
    await click(/Lamp/)
    disk = { design: emptyDesign('Lamp of an agent'), mark: 'b' }
    await click('Place LED')
    await userEvent.keyboard('{Enter}')
    await click('Take the other')
    expect(await screen.findByRole('application', { name: /Lamp of an agent/ })).toBeTruthy()
    // What was here is one step back
    await click('Undo')
    await waitFor(() => expect(refs()).toEqual(['D1']))
  })

  it('keeps the person’s version when they say so', async () => {
    show()
    await click(/Lamp/)
    disk = { design: emptyDesign('Lamp of an agent'), mark: 'b' }
    await click('Place LED')
    await userEvent.keyboard('{Enter}')
    await click('Keep mine')
    await waitFor(() => expect(refs()).toEqual(['D1']))
    expect(disk.design.name).toBe('Lamp')
  })

  it('is ready to place a part that was sent to it', async () => {
    const { id, name, version, value } = builtIn[0]
    show({ name, item: { type: 'part', value: { id, name, version, ...(value as object) } } })
    expect(await screen.findByText(`Open the schematic that ${name} goes on.`)).toBeTruthy()
    await click(/Lamp/)
    expect(await screen.findByText(`Choose a place for ${name}`)).toBeTruthy()
    screen.getByRole('application').focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(disk.design.sheets['main'].parts).toHaveLength(1))
  })

  it('opens a circuit that was sent to it', async () => {
    show({ name: 'Lamp', item: { type: 'circuit', value: { name: 'Lamp', parts: [], nets: [], file: { path: FILE } } } })
    expect(await screen.findByRole('application', { name: /Lamp/ })).toBeTruthy()
    expect(within(screen.getByRole('complementary', { name: 'Details' })).getByText(FILE)).toBeTruthy()
  })
})

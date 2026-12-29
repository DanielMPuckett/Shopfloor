// @vitest-environment happy-dom
import * as React from 'react'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigImportCommitResult, ConfigImportDraft, LibraryItem, LibraryItemInProject, LocalLibraryCopy } from '@shared/ipc-types'
import { renderPage, stubApi } from '@renderer/testing/render-page'
import { Library } from '../Library'

const ITEM: LibraryItem = { id: 'i', kind: 'skill', name: 'Reviewing', content: 'Read it.\nTwice.', version: 2, createdAt: 0, updatedAt: 0 }
const COPY: LocalLibraryCopy = {
  id: 'c', originItemId: 'i', originVersion: 1, kind: 'skill', name: 'Reviewing', content: 'Read it.\nOnce.', isDirty: false, createdAt: 0, updatedAt: 0
}
const project = (name: string, copy: LocalLibraryCopy | null, problem?: string): LibraryItemInProject => ({
  projectId: name, projectName: name, projectPath: `/${name}`, copy, problem
})

let items: LibraryItem[]
let projects: LibraryItemInProject[]
const library = {
  listItems: vi.fn(async () => items),
  listProjects: vi.fn(async () => projects),
  copyItemIntoProject: vi.fn(async (path: string) => {
    projects = projects.map((p) => (p.projectPath === path ? { ...p, copy: { ...COPY, originVersion: 2 } } : p))
    return COPY
  }),
  takeNewVersion: vi.fn(async () => {
    projects = projects.map((p) => (p.copy == null ? p : { ...p, copy: { ...p.copy, originVersion: 2, isDirty: false } }))
    return COPY
  }),
  updateItem: vi.fn(async (_id: string, content: string, version: number) => ({ ...ITEM, content, version: version + 1 })),
  createItem: vi.fn(async () => ITEM),
  updateLocalCopy: vi.fn(async (_path: string, _id: string, content: string) => ({ ...COPY, content, isDirty: true, updatedAt: 1 })),
  publishLocalCopyBack: vi.fn(async () => ({ item: { ...ITEM, version: 3 }, copy: { ...COPY, originVersion: 3 } })),
  suggestContent: vi.fn(async () => ({ ok: true, content: 'Better' })),
  pickImportDirectory: vi.fn(async () => '/folder'),
  importClaudeDirectory: vi.fn(async (): Promise<ConfigImportDraft[]> => []),
  commitImport: vi.fn(async (): Promise<ConfigImportCommitResult> => ({ committed: [], failed: [] }))
}

async function open(): Promise<void> {
  stubApi({ library })
  renderPage(<Library />, '/library', '/library')
  await userEvent.click(await screen.findByRole('button', { name: 'Reviewing' }))
}
const row = async (name: string): Promise<ReturnType<typeof within>> => within(await screen.findByRole('listitem', { name }))

beforeEach(() => {
  vi.clearAllMocks()
  items = [ITEM]
  projects = []
})

describe('Library', () => {
  it('adds an item to a project that does not have it', async () => {
    projects = [project('Shop', null), project('Moved', null, 'The folder of this project is not there.')]
    await open()
    expect((await row('Moved')).queryByRole('button')).toBeNull()
    await userEvent.click((await row('Shop')).getByRole('button', { name: 'Add to project' }))
    expect(library.copyItemIntoProject).toHaveBeenCalledWith('/Shop', 'i')
    expect(await (await row('Shop')).findByText('Up to date')).toBeTruthy()
  })

  it('shows the changes before it updates an old copy', async () => {
    projects = [project('Shop', { ...COPY, isDirty: true })]
    await open()
    expect((await row('Shop')).getByText('Newer version available')).toBeTruthy()
    expect((await row('Shop')).getByText('Changed here')).toBeTruthy()
    await userEvent.click((await row('Shop')).getByRole('button', { name: 'See changes' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText('Once.')).toBeTruthy()
    expect(dialog.getByText('Twice.')).toBeTruthy()
    expect(dialog.getByText('This replaces what was changed in Shop')).toBeTruthy()
    expect(library.takeNewVersion).not.toHaveBeenCalled()
    await userEvent.click(dialog.getByRole('button', { name: 'Update copy' }))
    expect(library.takeNewVersion).toHaveBeenCalledWith('/Shop', projects[0].copy && { ...COPY, isDirty: true }, 2)
    expect(await (await row('Shop')).findByText('Up to date')).toBeTruthy()
  })

  it('says why an update was refused, and keeps the changes in view', async () => {
    projects = [project('Shop', COPY)]
    library.takeNewVersion.mockRejectedValueOnce(new Error('This was changed in the meantime.'))
    await open()
    await userEvent.click((await row('Shop')).getByRole('button', { name: 'See changes' }))
    await userEvent.click(screen.getByRole('button', { name: 'Update copy' }))
    expect((await screen.findByRole('alert')).textContent).toBe('This was changed in the meantime.')
    expect(screen.getByText('Twice.')).toBeTruthy()
  })

  it('changes a copy in its project, and publishes it only when asked', async () => {
    projects = [project('Shop', COPY)]
    await open()
    await userEvent.click((await row('Shop')).getByRole('button', { name: 'Open copy' }))
    expect(screen.getByText(/copy in Shop, from version 1/)).toBeTruthy()
    await userEvent.type(screen.getByLabelText('Skill text'), ' Mine.')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(library.updateLocalCopy).toHaveBeenCalledWith('/Shop', 'c', 'Read it.\nOnce. Mine.')
    expect(library.publishLocalCopyBack).not.toHaveBeenCalled()
    await userEvent.click(await screen.findByRole('button', { name: 'Publish to library' }))
    expect(library.publishLocalCopyBack).toHaveBeenCalledWith('/Shop', 'c')
    expect(await screen.findByText(/from version 3/)).toBeTruthy()
  })

  it('saves a new version of an item in the library', async () => {
    await open()
    await userEvent.type(screen.getByLabelText('Skill text'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(library.updateItem).toHaveBeenCalledWith('i', 'Read it.\nTwice.!', 2)
    expect(await screen.findByText('Skill, version 3')).toBeTruthy()
  })

  it('asks before it drops something that is not saved', async () => {
    await open()
    await userEvent.type(screen.getByLabelText('Skill text'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'New' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Persona' }))
    expect(screen.getByLabelText('Skill text')).toBeTruthy()
    await userEvent.click(await screen.findByRole('button', { name: 'Discard changes' }))
    expect(await screen.findByLabelText('Persona name')).toBeTruthy()
  })

  it('makes a suggestion part of the text only when it is applied', async () => {
    await open()
    await userEvent.type(screen.getByLabelText('What should it write or change?'), 'shorter')
    await userEvent.click(screen.getByRole('button', { name: 'Suggest' }))
    expect(await screen.findByText('Better')).toBeTruthy()
    expect(screen.queryByDisplayValue('Better')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(screen.getByDisplayValue('Better')).toBeTruthy()
  })

  it('imports what was picked, and keeps what failed with its reason', async () => {
    const draft = (name: string, more: Partial<ConfigImportDraft> = {}): ConfigImportDraft => ({ kind: 'skill', name, content: 'x', sourcePath: name, skipped: false, ...more })
    library.importClaudeDirectory.mockResolvedValueOnce([draft('good'), draft('double'), draft('odd', { skipped: true, skipReason: 'Not readable' })])
    library.commitImport.mockResolvedValueOnce({ committed: [{ kind: 'skill', name: 'good', item: { ...ITEM, name: 'good' } }], failed: [{ kind: 'skill', name: 'double', reason: 'There is one already' }] })
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Import' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'From a .claude folder' }))
    expect(await screen.findByText('Not readable')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Add 2 to library' }))
    expect(await screen.findByText('There is one already')).toBeTruthy()
    expect(screen.queryByText('good')).toBeNull()
  })
})

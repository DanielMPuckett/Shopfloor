import { ipcMain } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { basename } from 'path'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { libraryKind, type EntryRef, type ForeignEntries, type LibraryContents, type LibraryEntry, type LibraryUse, type NewEntry, type OwnPlace, type UsesFound } from '../../shared/library/kinds'
import { approveDraft, changeEntry, copyEntry, createEntry, deleteEntry, entryText, EntryInUse, findUses, getEntry, importEntry, libraryRoots, listEntries, updateDesigns, type LibraryRoots } from '../library/tool-library'
import { pickPath, pickSavePath } from '../open-dialog'

/** The library of each tool, for the screens. `projects` are the ones in the user's list. */
export function registerToolLibraryHandlers(projects: () => Array<{ id: string; path: string }>): void {
  const rootsOf = (projectId?: string): LibraryRoots => {
    if (projectId == null) return libraryRoots()
    const project = projects().find((p) => p.id === projectId)
    if (project == null) throw new Error('This project is not in your list.')
    return libraryRoots(project.path)
  }
  /** The projects whose designs could use an entry. */
  const reach = (projectId: string | undefined, { place }: EntryRef): string[] =>
    projects().filter((p) => place !== 'project' || p.id === projectId).map((p) => p.path)
  const existing = (projectId: string | undefined, ref: EntryRef): LibraryEntry => {
    const entry = getEntry(rootsOf(projectId), ref.place, ref.kind, ref.id)
    if (entry == null) throw new Error('This is no longer in the library.')
    return entry
  }
  const filters = (kind: string): Electron.FileFilter[] => [{ name: `Shopfloor ${libraryKind(kind).name}`, extensions: ['yaml'] }]
  const handle = <T extends unknown[]>(channel: string, run: (projectId: string | undefined, ...args: T) => unknown): void =>
    ipcMain.handle(channel, (_event, projectId: string | undefined, ...args) => run(projectId, ...(args as T)))

  ipcMain.handle(IPC_CHANNELS.TOOL_LIBRARY_LIST, (_event, kind: string, projectId?: string): LibraryContents => listEntries(rootsOf(projectId), kind))
  // Only what a person made comes through here, so none of it is a draft
  handle(IPC_CHANNELS.TOOL_LIBRARY_CREATE, (projectId, place: OwnPlace, { kind, name, value }: NewEntry) => createEntry(rootsOf(projectId), place, { kind, name, value }))
  handle(IPC_CHANNELS.TOOL_LIBRARY_CHANGE, (projectId, entry: LibraryEntry) => changeEntry(rootsOf(projectId), entry))
  handle(IPC_CHANNELS.TOOL_LIBRARY_APPROVE, (projectId, entry: LibraryEntry) => approveDraft(rootsOf(projectId), entry))
  handle(IPC_CHANNELS.TOOL_LIBRARY_COPY, (projectId, from: EntryRef, to: OwnPlace) => copyEntry(rootsOf(projectId), from, to))
  handle(IPC_CHANNELS.TOOL_LIBRARY_IMPORT, async (projectId, kindId: string, place: OwnPlace): Promise<LibraryEntry | ForeignEntries | null> => {
    const { foreign, name } = libraryKind(kindId)
    const both = [{ name: `Shopfloor ${name}`, extensions: ['yaml'] }, ...(foreign != null ? [{ name: `${foreign.program} library`, extensions: [foreign.extension] }] : [])]
    const path = await pickPath({ properties: ['openFile'], filters: foreign != null ? [{ name: `All that hold a ${name}`, extensions: both.flatMap((f) => f.extensions) }, ...both] : both })
    if (path == null) return null
    const text = readFileSync(path, 'utf8')
    if (foreign == null || !path.toLowerCase().endsWith(`.${foreign.extension}`)) return importEntry(rootsOf(projectId), place, kindId, text)
    const entries = foreign.read(text).map((entry) => ({ kind: kindId, ...entry }))
    if (entries.length === 0) throw new Error(`There is no ${name} in this file.`)
    return { file: basename(path), entries }
  })
  handle(IPC_CHANNELS.TOOL_LIBRARY_EXPORT, async (projectId, ref: EntryRef) => {
    const entry = existing(projectId, ref)
    const path = await pickSavePath(`${entry.name}.yaml`, { filters: filters(ref.kind) })
    if (path != null) writeFileSync(path, entryText(entry))
    return path
  })
  handle(IPC_CHANNELS.TOOL_LIBRARY_FIND_USES, (projectId, ref: EntryRef) => findUses(reach(projectId, ref), existing(projectId, ref)))
  handle(IPC_CHANNELS.TOOL_LIBRARY_UPDATE_DESIGNS, (projectId, ref: EntryRef, seen: string, designs: LibraryUse[]) =>
    updateDesigns(rootsOf(projectId), ref, reach(projectId, ref), seen, designs)
  )
  handle(IPC_CHANNELS.TOOL_LIBRARY_DELETE, async (projectId, ref: EntryRef, evenIfUsed?: boolean): Promise<UsesFound | null> => {
    try {
      await deleteEntry(rootsOf(projectId), ref, reach(projectId, ref), evenIfUsed)
      return null
    } catch (err) {
      if (err instanceof EntryInUse) return err.found
      throw err
    }
  })
}

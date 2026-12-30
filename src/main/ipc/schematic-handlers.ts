import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { SCHEMATIC_METHODS, type SchematicsApi } from '../../shared/schematics'
import { pickPath } from '../open-dialog'
import { addSchematic, createSchematic, listSchematics, markOfSchematic, openSchematic, saveSchematic } from '../tools/schematic-editor/files'
import { openKicad } from '../tools/schematic-editor/import-kicad'

/** The Schematic editor's files. `projects` are the ones in the user's list. */
export function registerSchematicHandlers(projects: () => Array<{ id: string; path: string }>): void {
  const pathOf = (projectId: string): string => {
    const project = projects().find((p) => p.id === projectId)
    if (project == null) throw new Error('This project is not in your list.')
    return project.path
  }
  const api: SchematicsApi = {
    list: (id) => listSchematics(pathOf(id)),
    open: async (id, file) => openSchematic(pathOf(id), file),
    mark: async (id, file) => markOfSchematic(pathOf(id), file),
    save: async (id, file, design, seen) => saveSchematic(pathOf(id), file, design, seen),
    create: async (id, name) => createSchematic(pathOf(id), name),
    importKicad: async (id) => {
      const project = pathOf(id)
      const path = await pickPath({ properties: ['openFile'], filters: [{ name: 'KiCad project or schematic', extensions: ['kicad_sch', 'kicad_pro'] }] })
      if (path == null) return null
      const { design, leftOut } = openKicad(path.replace(/\.kicad_pro$/, '.kicad_sch'))
      return { ...addSchematic(project, design), leftOut }
    }
  }
  ipcMain.handle(IPC_CHANNELS.SCHEMATIC_CALL, (_event, method: string, ...args: unknown[]) => {
    const name = SCHEMATIC_METHODS.find((m) => m === method)
    if (name == null) throw new Error(`The Schematic editor has no "${method}".`)
    return (api[name] as (...given: unknown[]) => unknown)(...args)
  })
}

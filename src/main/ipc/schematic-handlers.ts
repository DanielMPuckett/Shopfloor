import { ipcMain } from 'electron'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { basename, join } from 'path'
import { checkedDesign, CIRCUIT_FILE, sheetUses } from '../../shared/circuit/design'
import { writeNetlist } from '../../shared/circuit/kicad/write'
import { sheetSvg } from '../../shared/circuit/svg'
import { IPC_CHANNELS } from '../../shared/ipc-types'
import { SCHEMATIC_METHODS, type SchematicsApi } from '../../shared/schematics'
import { pickPath, pickSavePath } from '../open-dialog'
import { kicadFiles } from '../tools/schematic-editor/export'
import { addSchematic, createSchematic, listSchematics, markOfSchematic, openSchematic, saveSchematic } from '../tools/schematic-editor/files'
import { openKicad } from '../tools/schematic-editor/import-kicad'

/** The Schematic editor's files. `projects` are the ones in the user's list, and `copyOf` gives the folder a run works in. */
export function registerSchematicHandlers(projects: () => Array<{ id: string; path: string }>, copyOf: (projectPath: string, runId: string) => string | undefined): void {
  const pathOf = (place: string): string => {
    const [projectId, runId] = place.split('/runs/')
    const project = projects().find((p) => p.id === projectId)
    if (project == null) throw new Error('This project is not in your list.')
    if (runId == null) return project.path
    const copy = copyOf(project.path, runId)
    if (copy == null || !existsSync(copy)) throw new Error('The run no longer has a copy of the project.')
    return copy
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
    },
    exportFile: async (_id, file, given, form, sheet = '') => {
      const design = checkedDesign(given)
      const base = basename(file).replace(CIRCUIT_FILE, '')
      if (form === 'kicad') {
        const files = kicadFiles(design, base)
        const inside = await pickPath({ title: 'Choose where the folder of the KiCad project goes', properties: ['openDirectory', 'createDirectory'] })
        if (inside == null) return null
        // A project that is already there stays as it is
        let folder = join(inside, base)
        for (let n = 2; existsSync(folder); n++) folder = join(inside, `${base}-${n}`)
        mkdirSync(folder)
        for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text)
        return { path: folder, missing: [] }
      }
      const use = sheetUses(design).find((u) => u.path === sheet)
      if (use == null) throw new Error('This sheet is no longer in the schematic.')
      const picture = [base, ...use.names].join(' - ')
      const [name, type, extension] = typeof form === 'object' ? [picture, 'PNG picture', 'png'] : { netlist: [base, 'KiCad netlist', 'net'], pdf: [base, 'PDF file', 'pdf'], svg: [picture, 'SVG picture', 'svg'] }[form]
      const { bytes, missing } = typeof form === 'object' ? { bytes: form.png, missing: [] }
        : form === 'pdf' ? await (await import('../tools/schematic-editor/pdf')).designPdf(design)
        : { bytes: form === 'svg' ? sheetSvg(design, use) : writeNetlist(design, basename(file)), missing: [] }
      const path = await pickSavePath(`${name}.${extension}`, { filters: [{ name: type, extensions: [extension] }] })
      if (path == null) return null
      writeFileSync(path, bytes)
      return { path, missing }
    }
  }
  ipcMain.handle(IPC_CHANNELS.SCHEMATIC_CALL, (_event, method: string, ...args: unknown[]) => {
    const name = SCHEMATIC_METHODS.find((m) => m === method)
    if (name == null) throw new Error(`The Schematic editor has no "${method}".`)
    return (api[name] as (...given: unknown[]) => unknown)(...args)
  })
}

import type { CircuitDesign } from './circuit/design'
import type { KicadImport } from './circuit/kicad/read'

/** A schematic in a project. */
export interface SchematicFile {
  /** From the project's folder. */
  file: string
  name: string
  /** Why it can't be opened. */
  problem?: string
}

export interface OpenSchematic {
  file: string
  design: CircuitDesign
  /** Stands for the content of the file, to notice a change by somebody else. */
  mark: string
}

/** The copy of a project that a run works on, in place of the id of the project. */
export const copyOfRun = (projectId: string, runId: string): string => `${projectId}/runs/${runId}`

/** What the Schematic editor's screen asks for. `projectId` can also be the copy of a run. */
export interface SchematicsApi {
  list: (projectId: string) => Promise<SchematicFile[]>
  open: (projectId: string, file: string) => Promise<OpenSchematic>
  /** The mark of the file as it is now. Null when it is gone. */
  mark: (projectId: string, file: string) => Promise<string | null>
  /**
   * Saves a design and gives its new mark. `seen` is the mark of what was changed. When the file has
   * other content by now, nothing is saved and it gives null. Without `seen`, it writes over it.
   */
  save: (projectId: string, file: string, design: CircuitDesign, seen?: string) => Promise<string | null>
  /** Makes an empty schematic, in the folder `circuits`. */
  create: (projectId: string, name: string) => Promise<OpenSchematic>
  /** Asks for a KiCad project and takes it into the folder `circuits`. Null when the person cancels. */
  importKicad: (projectId: string) => Promise<(OpenSchematic & Pick<KicadImport, 'leftOut'>) | null>
  /**
   * Asks where to save the design in the form of another program, and gives the path of what it wrote. `file` is the
   * schematic, for its name. Null when the person cancels. `sheet` leads to the sheet of a picture.
   */
  exportFile: (projectId: string, file: string, design: CircuitDesign, form: ExportForm, sheet?: string) => Promise<{ path: string; missing: string[] } | null>
}

/** A PNG picture is made on the screen, so it comes with its content. */
export type ExportForm = 'kicad' | 'netlist' | 'pdf' | 'svg' | { png: Uint8Array }

export const SCHEMATIC_METHODS = ['list', 'open', 'mark', 'save', 'create', 'importKicad', 'exportFile'] as const satisfies ReadonlyArray<keyof SchematicsApi>

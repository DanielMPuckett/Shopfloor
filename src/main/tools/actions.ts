import type { PortItem } from '../../shared/pipeline-types'
import type { TaskItem } from '../../shared/item-types'
import type { ToolActionOutcome } from '../../shared/tools'
import type { AuthorizedNetwork } from '../authorized/network'
import { run as runIsolated } from './isolated-run-space/run'
import { list, remove, restore, save, setUp } from './isolated-run-space/snapshots'
import { analyze } from './packet-analyzer/analyze'
import { recordAction } from './packet-analyzer/record-action'
import { checkRefs } from './password-and-secrets-vault/check-refs'
import { checkWiringAction } from './schematic-editor/check-wiring'
import { exportAction } from './schematic-editor/export'
import { importKicad } from './schematic-editor/import-kicad'
import { checkReady } from './work-board/check-ready'

export type OptionValues = Record<string, string | number | boolean | undefined>

export interface ToolActionInput {
  /** Every item received that isn't a task, by itself or attached to one, whichever port it came through. */
  items: PortItem[]
  /** The tasks received, or else the run's own. */
  tasks: TaskItem[]
  options: OptionValues
  /** The project folder, or the run's copy of it. */
  cwd: string
  /** The only way to another system. Given to an action with a `target`, once that is on the project's list. */
  network?: AuthorizedNetwork
  /** Shows what an action prints while it works. */
  onOutput?: (text: string) => void
}

export type RunToolAction = (input: ToolActionInput) => ToolActionOutcome | Promise<ToolActionOutcome>

/** What runs each action in src/shared/tools.ts, by `tool/action`. Must not load Electron: the command runs without it. */
export const TOOL_ACTIONS: Readonly<Record<string, RunToolAction>> = {
  'isolated-run-space/run': runIsolated,
  'isolated-run-space/set-up': setUp,
  'isolated-run-space/save-snapshot': save,
  'isolated-run-space/list-snapshots': list,
  'isolated-run-space/restore-snapshot': restore,
  'isolated-run-space/delete-snapshot': remove,
  'packet-analyzer/analyze': analyze,
  'packet-analyzer/record': recordAction,
  'password-and-secrets-vault/check-refs': checkRefs,
  'schematic-editor/check-wiring': checkWiringAction,
  'schematic-editor/export': exportAction,
  'schematic-editor/import-kicad': importKicad,
  'work-board-and-backlog/check-ready': checkReady
}

import type { PortItem } from '../../shared/pipeline-types'
import type { TaskItem } from '../../shared/item-types'
import type { ToolActionOutcome } from '../../shared/tools'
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
}

export type RunToolAction = (input: ToolActionInput) => ToolActionOutcome | Promise<ToolActionOutcome>

/** What runs each action in src/shared/tools.ts, by `tool/action`. Must not load Electron: the command runs without it. */
export const TOOL_ACTIONS: Readonly<Record<string, RunToolAction>> = {
  'work-board-and-backlog/check-ready': checkReady
}

/** The action could not start, for example because it did not get what it works on. */
export class ToolInputError extends Error {}

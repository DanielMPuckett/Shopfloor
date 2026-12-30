import type { ToolLesson } from './lesson'
import { packetsWebPage } from './packets'
import { runSpaceBreakOut } from './run-space'
import { schematicFirstCircuit } from './schematic'
import { vaultFirstSecret } from './vault'
import { workBoardFirstTask, workBoardSplitGoal } from './work-board'

/** The lessons of every built tool. A tool counts as finished only with one: a test checks it. */
export const TOOL_LESSONS: readonly ToolLesson[] = [workBoardFirstTask, workBoardSplitGoal, runSpaceBreakOut, vaultFirstSecret, schematicFirstCircuit, packetsWebPage]

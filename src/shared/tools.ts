import type { PortItem } from './pipeline-types'

// ---------------------------------------------------------------------------
// The tools built into Shopfloor and what each can do. This one list is what
// `shopfloor tool`, the pipeline editor and agents all go by. The rules every
// tool follows are in docs/tools/how-tools-work.md; what runs an action is in
// src/main/tools.
// ---------------------------------------------------------------------------

export interface ToolInfo {
  id: string
  name: string
  /** Item types this tool can receive. `any` accepts everything. Every tool also accepts a `task`. */
  accepts: readonly string[]
  /** Item types this tool can make. Every tool also returns the `task` it worked on. */
  produces?: readonly string[]
  /** Ids of the tools a person most often goes to next. */
  worksWith?: readonly string[]
  group?: string
  summary?: string
  /** The command a pipeline step runs, for example `shopfloor tool schematic-editor check-wiring`. */
  command?: string
}

export interface ToolOption {
  /** Written as `--name` on the command line. */
  name: string
  summary: string
  kind: 'text' | 'number' | 'flag'
  required?: boolean
}

export interface ToolAction {
  id: string
  name: string
  /** One sentence that says what it does and, for a check, when it passes. */
  summary: string
  options?: readonly ToolOption[]
}

/** A tool that exists, with its actions. */
export interface BuiltTool extends ToolInfo {
  group: string
  summary: string
  actions: readonly ToolAction[]
}

/** One thing an action measured, so a person can see why it passed or failed. */
export interface ToolMeasure {
  name: string
  value: string | number
  /** Left out when it only informs. */
  ok?: boolean
}

/** What a tool's action found. Kept with the run. */
export interface ToolResult {
  tool: string
  action: string
  passed: boolean
  /** One sentence. */
  summary: string
  measures: ToolMeasure[]
}

export interface ToolActionOutcome {
  passed: boolean
  summary: string
  measures?: ToolMeasure[]
  /** What it made. Attached to the task it worked on, too. */
  items?: PortItem[]
}

export const BUILT_TOOLS: readonly BuiltTool[] = [
  {
    id: 'work-board-and-backlog',
    name: 'Work board and backlog',
    group: 'Project and product planning',
    summary: 'Tracks tasks through custom stages, with sprints and automation.',
    accepts: ['any'],
    produces: ['task'],
    worksWith: ['bug-tracker', 'timeline-and-schedule-planner', 'product-roadmap'],
    actions: [
      {
        id: 'check-ready',
        name: 'Check that a task is ready',
        summary: 'Passes when every task it receives has a clear goal and says what must be true for it to be done.'
      }
    ]
  }
]

export function findTool(id: string): BuiltTool | undefined {
  return BUILT_TOOLS.find((t) => t.id === id)
}

/** The command that runs an action, as a pipeline step has it. */
export function toolCommand(toolId: string, actionId: string): string {
  return `shopfloor tool ${toolId} ${actionId}`
}

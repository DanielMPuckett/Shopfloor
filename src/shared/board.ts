// ---------------------------------------------------------------------------
// The Board of a project: its stages, the fields of its tasks, and where a
// task goes when something happens to its run. A person can change all of it.
// ---------------------------------------------------------------------------

import type { BoardImport, ImportChoices, ImportResult } from './board-import'

/** What happens to a task that can put it in another stage, in the order it usually happens. */
export const BOARD_EVENTS = [
  { id: 'new', label: 'It is added' },
  { id: 'started', label: 'A run starts' },
  { id: 'asks', label: 'A run needs you' },
  { id: 'review', label: 'A run passes, and its changes wait for a review' },
  { id: 'merged', label: 'Its changes are merged' },
  { id: 'passed', label: 'A run passes, with nothing to review' },
  { id: 'unchanged', label: 'A run passes, but changed nothing' },
  { id: 'failed', label: 'A run fails' },
  { id: 'stopped', label: 'You stop a run' }
] as const
export type BoardEvent = (typeof BOARD_EVENTS)[number]['id']

export interface BoardStage {
  id: string
  name: string
  /** How many tasks should be in it at most. More are allowed, but marked. */
  limit: number | null
  /** The pipeline that starts when a person puts a task in it. */
  start: string | null
}

export interface SprintPlan {
  name: string
  goal: string
  /** Text such as 2026-12-31. */
  startsOn: string | null
  endsOn: string | null
}
export interface Sprint extends SprintPlan {
  id: string
  state: 'planned' | 'active' | 'finished'
  /** Once it is finished. `to` is the sprint that the others moved to, or null for the backlog. */
  result?: { done: SprintTask[]; moved: SprintTask[]; to: string | null }
}
export interface SprintTask {
  id: string
  title: string
}

export const FIELD_KINDS = [
  { id: 'text', label: 'Text' },
  { id: 'number', label: 'Number' },
  { id: 'date', label: 'Date' },
  { id: 'choice', label: 'One of a list' },
  { id: 'labels', label: 'Several of a list' }
] as const
export type FieldKind = (typeof FIELD_KINDS)[number]['id']

export interface BoardField {
  id: string
  name: string
  kind: FieldKind
  /** What can be chosen, for the last two kinds. */
  options: string[]
}
/** A date is text such as 2026-12-31. */
export type FieldValue = string | number | string[]

/** The field that every board has: whether a task is a bug, a feature or something else. */
export const TYPE_FIELD = 'type'

export interface BoardSetup {
  /** From left to right. */
  stages: BoardStage[]
  fields: BoardField[]
  /** The stage that each event leads to. */
  moves: Record<BoardEvent, string>
  /** In the order they were made. */
  sprints: Sprint[]
}

/** How a task is connected to another one, as this task sees it. `bug` is one that was found in it. */
export type LinkKind = 'blocked-by' | 'blocks' | 'bug' | 'bug-of' | 'relates'
export const LINK_KINDS: ReadonlyArray<{ id: LinkKind; label: string }> = [
  { id: 'blocked-by', label: 'Is blocked by' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'bug', label: 'Has the bug' },
  { id: 'bug-of', label: 'Is a bug in' },
  { id: 'relates', label: 'Relates to' }
]
export interface TaskLink {
  taskId: string
  kind: LinkKind
}

export interface TaskRun {
  id: string
  pipeline: string | null
  state: 'waiting' | 'running' | 'needs-you' | 'done' | 'failed' | 'stopped'
  startedAt: number | null
  completedAt: number | null
  branch: string | null
}
export interface TaskMove {
  at: number
  from: string
  to: string
  /** In words. */
  cause: string
}
/** What GitHub says now. */
export interface OnGithub {
  kind: 'pull' | 'issue'
  number: number
  title: string
  url: string
  state: 'open' | 'draft' | 'merged' | 'closed'
}

export interface BoardApi {
  get: (projectId: string) => Promise<BoardSetup>
  addStage: (projectId: string, name: string) => Promise<BoardSetup>
  changeStage: (projectId: string, id: string, change: { name?: string; limit?: number | null; start?: string | null }) => Promise<BoardSetup>
  /** Every stage, in its new order. */
  orderStages: (projectId: string, ids: string[]) => Promise<BoardSetup>
  /** Its tasks, and those that events lead to it, go to the other stage from then on. */
  removeStage: (projectId: string, id: string, to: string) => Promise<BoardSetup>
  /** Says where a task goes when this happens. */
  setMove: (projectId: string, event: BoardEvent, stage: string) => Promise<BoardSetup>
  addField: (projectId: string, field: Omit<BoardField, 'id'>) => Promise<BoardSetup>
  /** A task that has an option which is gone loses it. */
  changeField: (projectId: string, id: string, change: { name?: string; options?: string[] }) => Promise<BoardSetup>
  orderFields: (projectId: string, ids: string[]) => Promise<BoardSetup>
  /** Every task loses its value. */
  removeField: (projectId: string, id: string) => Promise<BoardSetup>
  /** Puts a task before another one, or last in its sprint. Without a sprint it is in the backlog. */
  placeTask: (projectId: string, taskId: string, place: { sprint: string | null; before: string | null }) => Promise<BoardSetup>
  linkTask: (projectId: string, taskId: string, link: TaskLink) => Promise<BoardSetup>
  unlinkTask: (projectId: string, taskId: string, link: TaskLink) => Promise<BoardSetup>
  /** Makes a task for a bug that was found in this one. */
  reportBug: (projectId: string, taskId: string, title: string) => Promise<BoardSetup>
  /** The newest first. */
  runsOf: (projectId: string, taskId: string) => Promise<TaskRun[]>
  /** The pull requests of its runs and the issue it came from. This asks GitHub, unless the task has neither. */
  onGithub: (projectId: string, taskId: string) => Promise<OnGithub[]>
  /** What moved the task, the newest first. */
  movesOf: (projectId: string, taskId: string) => Promise<TaskMove[]>
  /** Asks for a file with tasks. Null when the person cancels. */
  readImport: (projectId: string) => Promise<BoardImport | null>
  /** The same file with other choices. */
  previewImport: (projectId: string, choices: ImportChoices) => Promise<BoardImport>
  addImport: (projectId: string, choices: ImportChoices) => Promise<ImportResult>
  addSprint: (projectId: string, plan: SprintPlan) => Promise<BoardSetup>
  changeSprint: (projectId: string, id: string, plan: SprintPlan) => Promise<BoardSetup>
  /** Only one that didn't start. Its tasks go back to the backlog. */
  removeSprint: (projectId: string, id: string) => Promise<BoardSetup>
  /** Only one at a time. */
  startSprint: (projectId: string, id: string) => Promise<BoardSetup>
  /** What isn't done moves to another sprint, or to the backlog. */
  finishSprint: (projectId: string, id: string, to: string | null) => Promise<BoardSetup>
}

export const BOARD_METHODS = ['get', 'addStage', 'changeStage', 'orderStages', 'removeStage', 'addField', 'changeField', 'orderFields', 'removeField', 'placeTask', 'linkTask', 'unlinkTask', 'reportBug', 'runsOf', 'movesOf', 'setMove', 'readImport', 'previewImport', 'addImport', 'onGithub', 'addSprint', 'changeSprint', 'removeSprint', 'startSprint', 'finishSprint'] as const satisfies ReadonlyArray<keyof BoardApi>

/** Whether a task in this stage is finished: runs that went well end there. */
export const isDoneStage = ({ moves }: BoardSetup, stage: string): boolean => stage === moves.merged || stage === moves.passed

/** The stage that only a run puts tasks in, or null when tasks also get there in another way. */
export function runStage({ moves }: BoardSetup): string | null {
  const isShared = BOARD_EVENTS.some(({ id }) => id !== 'started' && id !== 'asks' && moves[id] === moves.started)
  return isShared ? null : moves.started
}

/** A value as people read it. */
export const fieldText = (value: FieldValue): string => (Array.isArray(value) ? value.join(', ') : String(value))

/** Why a field can't have this value, or null. */
export function valueProblem({ name, kind, options }: Omit<BoardField, 'id'>, value: unknown): string | null {
  switch (kind) {
    case 'text':
      return typeof value === 'string' ? null : `${name} has to be text.`
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : `${name} has to be a number.`
    case 'date':
      return typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) ? null : `${name} has to be a date, such as 2026-12-31.`
    case 'choice':
      return typeof value === 'string' && options.includes(value) ? null : `${name} has no "${String(value)}" in its list.`
    case 'labels': {
      if (!Array.isArray(value)) return `${name} has to be a list.`
      const other: unknown = value.find((v) => typeof v !== 'string' || !options.includes(v))
      return other == null ? null : `${name} has no "${String(other)}" in its list.`
    }
  }
}

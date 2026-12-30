import type Database from 'better-sqlite3'
import { rmSync } from 'fs'
import { join } from 'path'
import { listAttachedItems } from './task-items'
import { listLinks } from './task-links'
import { isDoneStage, runStage, type BoardEvent } from '../../shared/board'
import { fieldValues, getBoard, setFields } from './board-setup'
import type { DoneWhen, Task, TaskChanges } from '../../shared/ipc-types'
import type { TaskItem } from '../../shared/item-types'
import type { PortItem } from '../../shared/pipeline-types'
import { noteMoves } from './task-moves'

interface TaskRow {
  id: string
  project_id: string
  title: string
  description: string | null
  status: string
  event: BoardEvent
  placed_stage: string | null
  started: number
  no_changes: number
  created_at: number
  position: number | null
  sprint_id: string | null
  done_when: string | null
  seen_stage: string | null
  seen_event: string | null
  is_evaluation: number
  run_id: string | null
  run_started_at: number | null
  updated_at: number
  source_issue_number: number | null
  source_issue_url: string | null
}

// A task's status is read from its latest run instead of being stored, so it
// can't fall behind when a run ends in a crash. `runs` has no creation time;
// rowid is its insertion order. `tasks.status` is no longer read.
//
// The stage on the board comes from the same run: `event` is the last thing that
// happened to it, and the board says where that leads. A person can put a task
// elsewhere, which holds until its run ends or is merged after that, or a new
// one starts.
const SELECT_TASKS = `
  SELECT t.id, t.project_id, t.title, t.description, t.created_at, t.source_issue_number, t.source_issue_url, t.position, t.sprint_id,
    t.done_when, t.seen_stage, t.seen_event, t.is_evaluation, r.id AS run_id, r.started_at AS run_started_at,
    MAX(t.updated_at, COALESCE(r.started_at, 0), COALESCE(r.completed_at, 0)) AS updated_at,
    CASE
      WHEN r.id IS NULL THEN 'waiting'
      WHEN r.status = 'success' THEN 'done'
      WHEN r.status = 'failed' THEN CASE WHEN r.stopped = 1 THEN 'stopped' ELSE 'failed' END
      WHEN EXISTS (SELECT 1 FROM run_pauses p WHERE p.run_id = r.id AND p.resolved_at IS NULL) THEN 'needs-you'
      WHEN r.status = 'running' THEN 'running'
      ELSE 'waiting'
    END AS status,
    r.id IS NOT NULL AS started,
    COALESCE(r.status = 'success' AND r.no_changes = 1, 0) AS no_changes,
    CASE
      WHEN r.id IS NULL THEN 'new'
      WHEN r.status NOT IN ('success', 'failed') THEN
        CASE WHEN EXISTS (SELECT 1 FROM run_pauses p WHERE p.run_id = r.id AND p.resolved_at IS NULL)
          THEN 'asks' ELSE 'started' END
      WHEN m.run_id IS NOT NULL THEN 'merged'
      WHEN r.stopped = 1 THEN 'stopped'
      WHEN r.status = 'failed' THEN 'failed'
      WHEN r.no_changes = 1 THEN 'unchanged'
      WHEN r.branch_name IS NOT NULL THEN 'review'
      ELSE 'passed'
    END AS event,
    CASE WHEN r.id IS NULL OR (r.status IN ('success', 'failed') AND t.placed_at >= MAX(COALESCE(r.completed_at, 0), COALESCE(m.merged_at, 0)))
      THEN t.placed_stage END AS placed_stage
  FROM tasks t
  LEFT JOIN runs r ON r.rowid = (SELECT MAX(latest.rowid) FROM runs latest WHERE latest.task_id = t.id)
  LEFT JOIN run_merges m ON m.run_id = r.id`

/** A task with what its stage comes from. */
export interface LoadedTask {
  task: Task
  event: BoardEvent
  run: { id: string; startedAt: number | null } | null
  /** Set when a run would have moved it to Done: why it is not there. */
  heldBack?: string[]
  /** What was written down last. */
  seen: { stage: string | null; event: string | null }
  isEvaluation: boolean
}

/** Every task of a project's database. Whether one is done can depend on others, so they are worked out together. */
export function loadTasks(db: Database.Database): Map<string, LoadedTask> {
  const rows = new Map((db.prepare(`${SELECT_TASKS} ORDER BY t.created_at DESC`).all() as TaskRow[]).map((row) => [row.id, row]))
  const board = getBoard(db)
  const fields = fieldValues(db)
  const links = listLinks(db)
  const loaded = new Map<string, LoadedTask>()

  // A task never waits for itself, also not through others: linkTask sees to that
  const load = (row: TaskRow): LoadedTask => {
    const known = loaded.get(row.id)
    if (known != null) return known
    const linked = links.get(row.id)
    const doneWhen = row.done_when != null ? (JSON.parse(row.done_when) as DoneWhen[]) : []
    const checks = [
      ...(row.event === 'failed' ? ['its last run failed'] : row.event === 'stopped' ? ['its last run was stopped'] : []),
      ...doneWhen.filter((d) => d.done !== true).map((d) => `“${d.text}” is not ticked`),
      ...(linked ?? []).flatMap(({ kind, taskId }) => {
        const other = kind === 'blocked-by' ? rows.get(taskId) : undefined
        return other != null && !isDoneStage(board, load(other).task.stage) ? [`it waits for “${other.title}”`] : []
      })
    ]
    const placed = board.stages.find((s) => s.id === row.placed_stage)
    const byRule = board.moves[row.event]
    const isHeld = placed == null && isDoneStage(board, byRule) && checks.length > 0 && row.started === 1
    const values = fields.get(row.id)
    const task: Task = {
      id: row.id,
      projectId: row.project_id,
      title: row.title,
      description: row.description ?? '',
      status: row.status as Task['status'],
      stage: placed?.id ?? (isHeld ? board.moves.asks : byRule),
      started: row.started === 1,
      noChanges: row.no_changes === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      sourceIssueNumber: row.source_issue_number,
      sourceIssueUrl: row.source_issue_url,
      position: row.position ?? 0,
      ...(row.sprint_id != null ? { sprintId: row.sprint_id } : {}),
      ...(values != null ? { fields: values } : {}),
      ...(doneWhen.length > 0 ? { doneWhen } : {}),
      ...(checks.length > 0 ? { openChecks: checks } : {}),
      ...(linked != null ? { links: linked } : {})
    }
    const result: LoadedTask = {
      task,
      event: row.event,
      run: row.run_id != null ? { id: row.run_id, startedAt: row.run_started_at } : null,
      ...(isHeld ? { heldBack: checks } : {}),
      seen: { stage: row.seen_stage, event: row.seen_event },
      isEvaluation: row.is_evaluation === 1
    }
    loaded.set(row.id, result)
    return result
  }
  for (const row of rows.values()) load(row)
  return new Map([...rows.keys()].flatMap((id) => (loaded.has(id) ? [[id, loaded.get(id) as LoadedTask] as const] : [])))
}

/** A project's tasks, newest first. Leaves out those that Shopfloor made itself, such as for an evaluation. */
export function listTasks(db: Database.Database, projectId: string): Task[] {
  const items = listAttachedItems(db, projectId)
  return [...loadTasks(db).values()].flatMap(({ task, isEvaluation }) => {
    if (isEvaluation || task.projectId !== projectId) return []
    const attached = items.get(task.id)
    return [attached != null ? { ...task, items: attached } : task]
  })
}

export const getTask = (db: Database.Database, taskId: string): Task | null => loadTasks(db).get(taskId)?.task ?? null

/** The titles of the unfinished tasks that a task waits for. */
export function blockersOf(db: Database.Database, taskId: string): string[] {
  const tasks = loadTasks(db)
  const board = getBoard(db)
  return (tasks.get(taskId)?.task.links ?? []).flatMap(({ kind, taskId: id }) => {
    const other = kind === 'blocked-by' ? tasks.get(id)?.task : undefined
    return other != null && !isDoneStage(board, other.stage) ? [other.title] : []
  })
}

/** Changes a task's text or fields, or puts it in another stage. */
export function updateTask(db: Database.Database, taskId: string, { title, description, stage, anyway, doneWhen, fields }: TaskChanges): Task {
  const task = getTask(db, taskId)
  if (task == null) throw new Error('This task is no longer there.')
  if (title?.trim() === '') throw new Error('A task needs a title.')
  const now = Date.now()
  const isMoved = stage != null && stage !== task.stage
  if (isMoved) {
    const board = getBoard(db)
    if (!board.stages.some((s) => s.id === stage)) throw new Error('This stage is no longer there.')
    if (stage === runStage(board)) throw new Error('Only a run puts a task there. Start one instead.')
    if (task.started && ['waiting', 'running', 'needs-you'].includes(task.status)) {
      throw new Error(`"${task.title}" has a run going. Stop the run before you move it.`)
    }
    if (isDoneStage(board, stage) && task.openChecks != null && anyway !== true) throw new Error(`"${task.title}" isn’t done yet: ${task.openChecks.join(', and ')}.`)
  }
  noteMoves(db)
  db.transaction(() => {
    db.prepare('UPDATE tasks SET title = ?, description = ?, updated_at = ? WHERE id = ?').run(
      title?.trim() ?? task.title, description ?? task.description, now, taskId
    )
    if (doneWhen != null) {
      const list = doneWhen.flatMap(({ text, done }) => (text.trim() !== '' ? [{ text: text.trim(), ...(done === true ? { done } : {}) }] : []))
      db.prepare('UPDATE tasks SET done_when = ? WHERE id = ?').run(list.length > 0 ? JSON.stringify(list) : null, taskId)
    }
    if (fields != null) setFields(db, taskId, fields)
    if (isMoved) db.prepare('UPDATE tasks SET placed_stage = ?, placed_at = ? WHERE id = ?').run(stage, now, taskId)
  })()
  const cause = !isMoved ? 'You changed what must be true' : anyway === true && task.openChecks != null ? `You moved it, although ${task.openChecks.join(', and ')}` : 'You moved it'
  // Others can have waited for this one
  noteMoves(db, (id) => (id === taskId ? cause : `You changed “${task.title}”`))
  return getTask(db, taskId) ?? task
}

/** Ticks what a step's result says is true. It never takes a tick away. */
export function tickDone(db: Database.Database, taskId: string, items: readonly PortItem[]): void {
  const said = new Set(items.flatMap(({ type, value }) => {
    const { id, doneWhen = [] } = type === 'task' ? (value as TaskItem) : {}
    return id === taskId && Array.isArray(doneWhen) ? doneWhen.flatMap((d) => (d.done === true ? [d.text] : [])) : []
  }))
  const row = db.prepare('SELECT done_when FROM tasks WHERE id = ?').get(taskId) as { done_when: string | null } | undefined
  if (said.size === 0 || row?.done_when == null) return
  const list = (JSON.parse(row.done_when) as DoneWhen[]).map((d) => (said.has(d.text) ? { ...d, done: true } : d))
  db.prepare('UPDATE tasks SET done_when = ? WHERE id = ?').run(JSON.stringify(list), taskId)
}

/** Deletes a task that never ran. The runs of others still count in Metrics and Grade history. */
export function deleteTask(db: Database.Database, projectPath: string, taskId: string): void {
  if (getTask(db, taskId)?.started === true) throw new Error('This task has runs, so it stays. Move it to Done instead.')
  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId)
  rmSync(join(projectPath, '.shopfloor', 'task-images', taskId), { recursive: true, force: true })
}

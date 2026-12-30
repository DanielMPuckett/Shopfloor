import type Database from 'better-sqlite3'
import { randomUUID } from 'crypto'
import { isDoneStage, type Sprint, type SprintPlan } from '../../shared/board'
import { getBoard } from './board-setup'
import { getTask, loadTasks } from './task-status'

// ---------------------------------------------------------------------------
// What to work on next: the order of the tasks, and which of them belong to a
// sprint, a few weeks of work with a goal.
// ---------------------------------------------------------------------------

export function listSprints(db: Database.Database): Sprint[] {
  const rows = db.prepare('SELECT id, name, goal, starts_on AS startsOn, ends_on AS endsOn, state, result_json AS result FROM sprints ORDER BY created_at, rowid').all() as Array<Omit<Sprint, 'result'> & { result: string | null }>
  return rows.map(({ result, ...sprint }) => ({ ...sprint, ...(result != null ? { result: JSON.parse(result) as Sprint['result'] } : {}) }))
}

function find(db: Database.Database, id: string): Sprint {
  const sprint = listSprints(db).find((s) => s.id === id)
  if (sprint == null) throw new Error('This sprint is no longer there.')
  return sprint
}

const isDay = (text: string | null): boolean => text == null || (/^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text)))

function checked(plan: SprintPlan): SprintPlan {
  const { name, goal, startsOn, endsOn } = plan
  if (name.trim() === '') throw new Error('A sprint needs a name.')
  if (!isDay(startsOn) || !isDay(endsOn)) throw new Error('A date has to be written such as 2026-12-31.')
  if (startsOn != null && endsOn != null && endsOn < startsOn) throw new Error('A sprint can’t end before it starts.')
  return { name: name.trim(), goal: goal.trim(), startsOn, endsOn }
}

export function addSprint(db: Database.Database, plan: SprintPlan): string {
  const { name, goal, startsOn, endsOn } = checked(plan)
  const id = randomUUID()
  db.prepare('INSERT INTO sprints (id, name, goal, starts_on, ends_on, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, name, goal, startsOn, endsOn, Date.now())
  return id
}

export function changeSprint(db: Database.Database, id: string, plan: SprintPlan): void {
  const { name, goal, startsOn, endsOn } = checked(plan)
  find(db, id)
  db.prepare('UPDATE sprints SET name = ?, goal = ?, starts_on = ?, ends_on = ? WHERE id = ?').run(name, goal, startsOn, endsOn, id)
}

export function removeSprint(db: Database.Database, id: string): void {
  if (find(db, id).state !== 'planned') throw new Error('This sprint has started, so it stays. Finish it instead.')
  db.prepare('DELETE FROM sprints WHERE id = ?').run(id)
}

export function startSprint(db: Database.Database, id: string): void {
  if (find(db, id).state !== 'planned') throw new Error('This sprint has started already.')
  const active = listSprints(db).find((s) => s.state === 'active')
  if (active != null) throw new Error(`Finish "${active.name}" first.`)
  const today = new Date()
  const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
  db.prepare("UPDATE sprints SET state = 'active', starts_on = COALESCE(starts_on, ?) WHERE id = ?").run(day, id)
}

export function finishSprint(db: Database.Database, id: string, to: string | null): void {
  if (find(db, id).state !== 'active') throw new Error('Only a sprint that is going can be finished.')
  const next = to != null ? find(db, to) : null
  if (next != null && next.state !== 'planned') throw new Error('Choose a sprint that didn’t start yet.')
  const board = getBoard(db)
  const tasks = [...loadTasks(db).values()].flatMap(({ task }) => (task.sprintId === id ? [task] : [])).sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  const done = tasks.filter((t) => isDoneStage(board, t.stage))
  const moved = tasks.filter((t) => !done.includes(t))
  const short = (list: typeof tasks): Array<{ id: string; title: string }> => list.map((t) => ({ id: t.id, title: t.title }))
  db.transaction(() => {
    const move = db.prepare('UPDATE tasks SET sprint_id = ? WHERE id = ?')
    for (const task of moved) move.run(to, task.id)
    db.prepare("UPDATE sprints SET state = 'finished', result_json = ? WHERE id = ?").run(JSON.stringify({ done: short(done), moved: short(moved), to: next?.name ?? null }), id)
  })()
}

/** Puts a task before another one, or last in its sprint or in the backlog. */
export function placeTask(db: Database.Database, taskId: string, { sprint, before }: { sprint: string | null; before: string | null }): void {
  if (sprint != null && find(db, sprint).state === 'finished') throw new Error('This sprint is finished.')
  const ids = (db.prepare('SELECT id, sprint_id FROM tasks ORDER BY position, rowid').all() as Array<{ id: string; sprint_id: string | null }>).filter((t) => t.id !== taskId)
  if (getTask(db, taskId) == null) throw new Error('This task is no longer there.')
  const last = ids.findLastIndex((t) => t.sprint_id === sprint) + 1
  const at = before != null ? ids.findIndex((t) => t.id === before) : last
  if (at < 0) throw new Error('This task is no longer there.')
  const order = [...ids.slice(0, at).map((t) => t.id), taskId, ...ids.slice(at).map((t) => t.id)]
  const move = db.prepare('UPDATE tasks SET position = ? WHERE id = ? AND position IS NOT ?')
  db.transaction(() => {
    db.prepare('UPDATE tasks SET sprint_id = ? WHERE id = ?').run(sprint, taskId)
    order.forEach((id, i) => move.run(i, id, i))
  })()
}

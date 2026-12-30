import type Database from 'better-sqlite3'
import type { BoardEvent, TaskMove } from '../../shared/board'
import { getBoard } from './board-setup'
import { loadTasks, type LoadedTask } from './task-status'

// ---------------------------------------------------------------------------
// What moved a task, and when. A task's stage is worked out from its runs and
// the board, so nobody "moves" it: this writes down each time it is in another
// stage than when somebody last looked.
// ---------------------------------------------------------------------------

const CAUSES: Record<BoardEvent, string> = {
  new: 'The task has no run',
  started: 'A run started',
  asks: 'A run needs an answer',
  review: 'A run passed, and its changes wait for a review',
  merged: 'Its changes were merged',
  passed: 'A run passed',
  unchanged: 'A run passed, but changed nothing',
  failed: 'A run failed',
  stopped: 'You stopped a run'
}

const because = ({ event, heldBack }: LoadedTask): string => (heldBack != null ? `${event === 'merged' ? CAUSES.merged : CAUSES.passed}, but ${heldBack.join(', and ')}` : CAUSES[event])

/** Writes down every move since the last time. `cause` is for the moves that no run made. */
export function noteMoves(db: Database.Database, cause: (taskId: string) => string = () => 'What it waited for changed', now = Date.now()): void {
  const board = getBoard(db)
  const nameOf = (id: string): string => board.stages.find((s) => s.id === id)?.name ?? ''
  const note = db.prepare('INSERT INTO task_moves (task_id, at, from_name, to_name, cause) VALUES (?, ?, ?, ?, ?)')
  const see = db.prepare('UPDATE tasks SET seen_stage = ?, seen_event = ? WHERE id = ?')
  db.transaction(() => {
    for (const loaded of loadTasks(db).values()) {
      const { task, run, event, seen } = loaded
      const mark = `${run?.id ?? ''} ${event}`
      const stage = nameOf(task.stage)
      if (seen.stage === stage && seen.event === mark) continue
      see.run(stage, mark, task.id)
      // It was there before moves were written down
      if (seen.stage == null) continue
      let from = seen.stage
      const isNewRun = run != null && seen.event?.startsWith(`${run.id} `) !== true
      if (isNewRun && event !== 'started') {
        // A short run started and ended in between
        const running = nameOf(board.moves.started)
        if (from !== running) note.run(task.id, run.startedAt ?? now, from, running, CAUSES.started)
        from = running
      }
      if (from !== stage) note.run(task.id, now, from, stage, seen.event === mark ? cause(task.id) : because(loaded))
    }
  })()
}

/** The newest first. */
export const listMoves = (db: Database.Database, taskId: string): TaskMove[] =>
  db.prepare('SELECT at, from_name AS "from", to_name AS "to", cause FROM task_moves WHERE task_id = ? ORDER BY id DESC').all(taskId) as TaskMove[]

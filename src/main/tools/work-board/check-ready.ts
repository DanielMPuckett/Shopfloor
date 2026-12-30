import type { ToolMeasure } from '../../../shared/tools'
import type { RunToolAction } from '../actions'
import { ToolInputError } from '../input-error'

/** Whether tasks say enough to start on them. */
export const checkReady: RunToolAction = ({ tasks }) => {
  if (tasks.length === 0) throw new ToolInputError('It needs a task, and received none.')

  const measures: ToolMeasure[] = tasks.map((task) => {
    const missing = [
      ...((task.description ?? '').trim() === '' ? ['a goal'] : []),
      ...((task.doneWhen ?? []).length === 0 ? ['what must be true for it to be done'] : [])
    ]
    const problems = [
      ...(missing.length > 0 ? [`needs ${missing.join(' and ')}`] : []),
      ...((task.blockedBy ?? []).length > 0 ? [`waits for ${(task.blockedBy ?? []).join(', ')}`] : [])
    ]
    return { name: task.title, value: problems.length === 0 ? 'ready' : problems.join(', and '), ok: problems.length === 0 }
  })
  const unready = measures.filter((m) => m.ok === false).length
  return {
    passed: unready === 0,
    summary: unready === 0 ? `Ready to start: ${tasks.length}` : `Not ready: ${unready} of ${tasks.length}`,
    measures
  }
}

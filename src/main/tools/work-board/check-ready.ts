import type { TaskItem } from '../../../shared/item-types'
import type { ToolMeasure } from '../../../shared/tools'
import { ToolInputError, type RunToolAction } from '../actions'

/** Whether tasks say enough to start on them. */
export const checkReady: RunToolAction = ({ items }) => {
  const tasks = items.filter((item) => item.type === 'task').map((item) => item.value as TaskItem)
  if (tasks.length === 0) throw new ToolInputError('It needs a task, and received none.')

  const measures: ToolMeasure[] = tasks.map((task) => {
    const missing = [
      ...((task.description ?? '').trim() === '' ? ['a goal'] : []),
      ...((task.doneWhen ?? []).length === 0 ? ['what must be true for it to be done'] : [])
    ]
    return { name: task.title, value: missing.length === 0 ? 'ready' : `needs ${missing.join(' and ')}`, ok: missing.length === 0 }
  })
  const unready = measures.filter((m) => m.ok === false).length
  return {
    passed: unready === 0,
    summary: unready === 0 ? `Ready to start: ${tasks.length}` : `Not ready: ${unready} of ${tasks.length}`,
    measures,
    items: tasks.map((value) => ({ type: 'task', value }))
  }
}

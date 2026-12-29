import type { Task } from '@shared/ipc-types'

/** Whether a task's status can still change without anyone starting it again. */
export const isUnfinished = (task: Task): boolean => ['waiting', 'running', 'needs-you'].includes(task.status)

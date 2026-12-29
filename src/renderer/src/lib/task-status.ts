import type { Task } from '@shared/ipc-types'

/** Whether a run of the task is going or queued, so that its status changes by itself. */
export const isUnfinished = (task: Task): boolean => task.started && ['waiting', 'running', 'needs-you'].includes(task.status)

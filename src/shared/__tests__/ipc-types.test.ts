import { describe, it, expect } from 'vitest'
import { IPC_CHANNELS } from '../ipc-types'

describe('IPC_CHANNELS', () => {
  it('has all required channel names', () => {
    expect(IPC_CHANNELS.PROJECTS_REGISTER).toBe('projects:register')
    expect(IPC_CHANNELS.PROJECTS_LIST).toBe('projects:list')
    expect(IPC_CHANNELS.TASKS_CREATE).toBe('tasks:create')
    expect(IPC_CHANNELS.TASKS_LIST).toBe('tasks:list')
    expect(IPC_CHANNELS.RUNS_GET).toBe('runs:get')
  })

  it('has all run event channels', () => {
    expect(IPC_CHANNELS.RUN_STEP_STARTED).toBe('run:step-started')
    expect(IPC_CHANNELS.RUN_MESSAGE).toBe('run:message')
    expect(IPC_CHANNELS.RUN_STEP_COMPLETED).toBe('run:step-completed')
    expect(IPC_CHANNELS.RUN_COMPLETED).toBe('run:completed')
    expect(IPC_CHANNELS.RUN_FAILED).toBe('run:failed')
  })
})

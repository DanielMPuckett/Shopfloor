import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'

const handlers = new Map<string, (...args: unknown[]) => unknown>()
vi.mock('electron', () => ({
  app: { getPath: () => ':memory:' },
  ipcMain: { handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, handler) },
  dialog: {},
  BrowserWindow: {}
}))

import { IPC_CHANNELS } from '../../shared/ipc-types'
import type { Project, Task } from '../../shared/ipc-types'
import { getDatabase } from '../db/database'
import { registerHandlers } from '../ipc/handlers'

let folder: string
let projectDb: Database.Database
const call = <T>(channel: string, ...args: unknown[]): T => handlers.get(channel)?.({}, ...args) as T
/** Starts the app with an empty list of projects, as after a reset or in another copy of the app. */
const startNewApp = (): void => registerHandlers(getDatabase(':memory:', 'global'), () => projectDb)

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'shopfloor-row-'))
  projectDb = getDatabase(':memory:', 'project')
  startNewApp()
  return () => {
    projectDb.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  }
})

const register = (): Project => call(IPC_CHANNELS.PROJECTS_REGISTER, folder)
const submit = (projectId: string, title: string): Task =>
  call(IPC_CHANNELS.TASKS_CREATE, projectId, { title, description: '' })

describe('the project in its own database', () => {
  it('takes tasks again after the app lost its list of projects, and keeps the old ones', () => {
    const old = register()
    submit(old.id, 'before')
    projectDb.prepare('INSERT INTO improvement_state (project_id, runs_since_grade) VALUES (?, 3)').run(old.id)
    startNewApp()
    const project = register()
    expect(project.id).not.toBe(old.id)
    submit(project.id, 'after')
    const titles = call<Task[]>(IPC_CHANNELS.TASKS_LIST, project.id).map((task) => task.title)
    expect(titles.sort()).toEqual(['after', 'before'])
    expect(projectDb.pragma('foreign_key_check')).toEqual([])
    expect(projectDb.prepare('SELECT project_id, runs_since_grade FROM improvement_state').all()).toEqual([
      { project_id: project.id, runs_since_grade: 3 }
    ])
  })

  it('takes tasks after its database was deleted', () => {
    const { id } = register()
    projectDb.close()
    projectDb = getDatabase(':memory:', 'project')
    expect(submit(id, 'after').title).toBe('after')
  })
})

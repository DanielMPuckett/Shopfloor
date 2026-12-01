import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import type { Project, Task, Run } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Mock electron — ipcMain.handle is captured so we can invoke handlers
// directly in tests.
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

const registeredHandlers = new Map<string, Handler>()

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/test-shopfloor')
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      registeredHandlers.set(channel, handler)
    })
  }
}))

// A minimal fake IpcMainInvokeEvent
const fakeEvent = {} as IpcMainInvokeEvent

function invoke(channel: string, ...args: unknown[]): unknown {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler(fakeEvent, ...args)
}

// ---------------------------------------------------------------------------
// Setup — fresh in-memory db + register handlers before each test
// ---------------------------------------------------------------------------

let currentDb: Database.Database | null = null

beforeEach(async () => {
  registeredHandlers.clear()
  currentDb = getDatabase(':memory:')

  // Import registerHandlers after clearing the map so handlers re-register
  const { registerHandlers } = await import('../ipc/handlers')
  registerHandlers(currentDb)
})

afterEach(() => {
  currentDb?.close()
  currentDb = null
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('projects:register', () => {
  it('registers a new project and returns a Project object', () => {
    // Use a path that exists (temp dir) so mkdirSync does not fail
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\test-shopfloor-project'
    const project = invoke('projects:register', projectPath) as Project

    expect(project.id).toBeDefined()
    expect(project.name).toBe('test-shopfloor-project')
    expect(project.path).toBe(projectPath)
    expect(typeof project.createdAt).toBe('number')
  })

  it('is idempotent — re-registering the same path returns the original record', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\test-shopfloor-idempotent'
    const first = invoke('projects:register', projectPath) as Project
    const second = invoke('projects:register', projectPath) as Project

    expect(second.id).toBe(first.id)
  })
})

describe('projects:list', () => {
  it('lists all registered projects', () => {
    invoke('projects:register', 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-list-a')
    invoke('projects:register', 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-list-b')

    const projects = invoke('projects:list') as Project[]
    expect(projects.length).toBe(2)
  })
})

describe('tasks:create and tasks:list', () => {
  it('creates a task and reads it back via list', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'Implement feature X',
      description: 'All the details'
    }) as Task

    expect(task.id).toBeDefined()
    expect(task.projectId).toBe(project.id)
    expect(task.title).toBe('Implement feature X')
    expect(task.status).toBe('pending')

    const tasks = invoke('tasks:list', project.id) as Task[]
    expect(tasks.length).toBe(1)
    expect(tasks[0].id).toBe(task.id)
  })
})

describe('runs:get', () => {
  it('returns null when no run exists for a task', () => {
    const result = invoke('runs:get', crypto.randomUUID()) as Run | null
    expect(result).toBeNull()
  })
})

describe('settings:set-theme / settings:get-theme', () => {
  it('stores and retrieves the theme', () => {
    invoke('settings:set-theme', 'dark')
    const theme = invoke('settings:get-theme') as string
    expect(theme).toBe('dark')
  })

  it('defaults to system when no theme has been set', () => {
    const theme = invoke('settings:get-theme') as string
    expect(theme).toBe('system')
  })

  it('updates the theme when set a second time', () => {
    invoke('settings:set-theme', 'light')
    invoke('settings:set-theme', 'dark')
    const theme = invoke('settings:get-theme') as string
    expect(theme).toBe('dark')
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'fs'
import type { IpcMainInvokeEvent } from 'electron'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import { saveStepOutputImages } from '../game/step-output-images'
import type { Project, Task, Run } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Mock electron — ipcMain.handle is captured so we can invoke handlers
// directly in tests.
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

const registeredHandlers = new Map<string, Handler>()

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => '/tmp/test-shopfloor'),
    getVersion: vi.fn(() => '0.1.0')
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      registeredHandlers.set(channel, handler)
    })
  }
}))

// electron-updater pulls in real Electron internals at import time (platform
// updater selection, etc.) which crashes the Vitest worker process when only
// a partial 'electron' mock is present — mock it out entirely here since
// these tests never exercise update:* behavior directly (see updater.test.ts).
vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn()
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

  it('persists sourceIssueNumber/sourceIssueUrl when the task is created from a GitHub issue', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-issue-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'Fix the bug from #42',
      description: 'Imported from GitHub',
      sourceIssueNumber: 42,
      sourceIssueUrl: 'https://github.com/owner/repo/issues/42'
    }) as Task

    expect(task.sourceIssueNumber).toBe(42)
    expect(task.sourceIssueUrl).toBe('https://github.com/owner/repo/issues/42')

    const tasks = invoke('tasks:list', project.id) as Task[]
    expect(tasks[0].sourceIssueNumber).toBe(42)
    expect(tasks[0].sourceIssueUrl).toBe('https://github.com/owner/repo/issues/42')
  })

  it('defaults sourceIssueNumber/sourceIssueUrl to null for free-form tasks', () => {
    const project = invoke(
      'projects:register',
      'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-nosource-proj'
    ) as Project

    const task = invoke('tasks:create', project.id, {
      title: 'A free-form task',
      description: 'No issue behind this one'
    }) as Task

    expect(task.sourceIssueNumber).toBeNull()
    expect(task.sourceIssueUrl).toBeNull()
  })
})

describe('tasks:create with images / tasks:get-images', () => {
  it('persists attached images to disk and returns their metadata', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-images'
    const project = invoke('projects:register', projectPath) as Project

    // 1x1 transparent PNG, base64-encoded
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

    const task = invoke('tasks:create', project.id, {
      title: 'Task with a screenshot',
      description: 'See attached',
      images: [{ name: 'shot.png', dataUrl: `data:image/png;base64,${pngBase64}` }]
    }) as Task

    const images = invoke('tasks:get-images', task.id) as Array<{
      filename: string
      filePath: string
    }>

    expect(images.length).toBe(1)
    expect(images[0].filename).toBe('shot.png')

    const written = readFileSync(images[0].filePath)
    expect(written.toString('base64')).toBe(pngBase64)
  })

  it('returns an empty array for a task with no images', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-tasks-no-images'
    const project = invoke('projects:register', projectPath) as Project
    const task = invoke('tasks:create', project.id, {
      title: 'Plain task',
      description: 'No attachments'
    }) as Task

    expect(invoke('tasks:get-images', task.id)).toEqual([])
  })
})

describe('run:get-message-image', () => {
  it('reads a persisted step-output image back as a data URL', () => {
    const projectPath = 'C:\\Users\\danie\\AppData\\Local\\Temp\\sf-step-output-image-test'
    const [persisted] = saveStepOutputImages(projectPath, 'run-1', 'msg-1', [
      { name: 'shot.png', dataUrl: 'data:image/png;base64,AAAA' }
    ])

    const result = invoke('run:get-message-image', { filePath: persisted.filePath }) as string
    expect(result).toBe('data:image/png;base64,AAAA')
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

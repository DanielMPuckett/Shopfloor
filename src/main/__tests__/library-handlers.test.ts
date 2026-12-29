import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import type Database from 'better-sqlite3'
import { getDatabase } from '../db/database'
import type { LibraryItem, LocalLibraryCopy } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Mock electron — ipcMain.handle is captured so we can invoke handlers
// directly, same pattern as handlers.test.ts.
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

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn()
  }
}))

// `../providers/registry` starts a real `setInterval` polling loop as a
// module-level side effect on import (`providerRegistry.startPolling()`) —
// unrelated to library IPC, but handlers.ts imports it transitively. Left
// real, that live timer races the test worker's fast teardown here (this
// file's tests are synchronous/in-memory, so the process exits quickly) and
// intermittently crashes the Vitest worker with a native assertion in
// better-sqlite3's cleanup. Mock it out so this suite stays hermetic.
vi.mock('../providers/registry', () => ({
  providerRegistry: {
    get: vi.fn(() => undefined),
    getStatuses: vi.fn(() => []),
    pingAll: vi.fn(async () => []),
    startPolling: vi.fn()
  }
}))

const fakeEvent = {} as IpcMainInvokeEvent

// `async` here (unlike a plain pass-through) matters: real Electron
// `ipcMain.handle` always hands the renderer a promise, even when the
// handler itself throws synchronously (as our input-validation helpers do).
// Without this, a synchronous throw would escape `invoke` as a thrown error
// instead of a rejected promise, and `.rejects.toThrow(...)` assertions
// below would fail despite the handler behaving correctly.
async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler(fakeEvent, ...args)
}

// ---------------------------------------------------------------------------
// Setup — a real global DB and a real project DB (two separate SQLite files,
// matching production: library_items lives only in the global DB,
// library_item_copies only in the per-project DB), wired through a
// getProjectDb stub keyed by a fake projectPath.
// ---------------------------------------------------------------------------

const PROJECT_PATH = '/fake/project'
const OTHER_PROJECT_PATH = '/fake/other-project'

let globalDb: Database.Database | null = null
let projectDb: Database.Database | null = null
let otherProjectDb: Database.Database | null = null

beforeEach(async () => {
  registeredHandlers.clear()
  globalDb = getDatabase(':memory:', 'global')
  projectDb = getDatabase(':memory:', 'project')
  otherProjectDb = getDatabase(':memory:', 'project')

  const { registerHandlers } = await import('../ipc/handlers')
  registerHandlers(globalDb, (path: string) => {
    if (path === PROJECT_PATH) return defined(projectDb)
    if (path === OTHER_PROJECT_PATH) return defined(otherProjectDb)
    throw new Error(`Unexpected projectPath in test: ${path}`)
  })
})

afterEach(() => {
  globalDb?.close()
  projectDb?.close()
  otherProjectDb?.close()
  globalDb = null
  projectDb = null
  otherProjectDb = null
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('library:create-item', () => {
  it('creates a global item at version 1', async () => {
    const item = (await invoke('library:create-item', {
      input: { kind: 'rule', name: 'no-any', content: 'Avoid `any`.' }
    })) as LibraryItem

    expect(item.id).toBeDefined()
    expect(item.kind).toBe('rule')
    expect(item.name).toBe('no-any')
    expect(item.version).toBe(1)
  })

  it('rejects an invalid kind before it reaches the database (clear error, no partial write)', async () => {
    await expect(
      invoke('library:create-item', { input: { kind: 'not-a-kind', name: 'x', content: 'y' } })
    ).rejects.toThrow(/Invalid library item kind/)

    const items = (await invoke('library:list-items', {})) as LibraryItem[]
    expect(items).toHaveLength(0)
  })

  it('rejects an empty name before it reaches the database', async () => {
    await expect(
      invoke('library:create-item', { input: { kind: 'rule', name: '  ', content: 'y' } })
    ).rejects.toThrow(/name must be a non-empty string/)

    const items = (await invoke('library:list-items', {})) as LibraryItem[]
    expect(items).toHaveLength(0)
  })

  it('rejects empty content before it reaches the database', async () => {
    await expect(
      invoke('library:create-item', { input: { kind: 'rule', name: 'x', content: '' } })
    ).rejects.toThrow(/content must be a non-empty string/)

    const items = (await invoke('library:list-items', {})) as LibraryItem[]
    expect(items).toHaveLength(0)
  })
})

describe('library:list-items / library:get-item', () => {
  it('lists items optionally filtered by kind, and fetches one by id', async () => {
    await invoke('library:create-item', { input: { kind: 'rule', name: 'r1', content: 'a' } })
    await invoke('library:create-item', { input: { kind: 'prompt', name: 'p1', content: 'b' } })

    const allItems = (await invoke('library:list-items', {})) as LibraryItem[]
    expect(allItems).toHaveLength(2)

    const rules = (await invoke('library:list-items', { kind: 'rule' })) as LibraryItem[]
    expect(rules.map((i) => i.name)).toEqual(['r1'])

    const fetched = (await invoke('library:get-item', { id: rules[0].id })) as LibraryItem
    expect(fetched).toEqual(rules[0])
  })

  it('returns null (not undefined-crash) for an unknown id', async () => {
    const result = await invoke('library:get-item', { id: 'missing' })
    expect(result).toBeNull()
  })
})

describe('library:copy-item-into-project', () => {
  it('copies a global item into one project without touching the global item or other projects', async () => {
    const item = (await invoke('library:create-item', {
      input: { kind: 'persona', name: 'reviewer', content: 'Be terse.' }
    })) as LibraryItem

    const copy = (await invoke('library:copy-item-into-project', {
      projectPath: PROJECT_PATH,
      itemId: item.id
    })) as LocalLibraryCopy

    expect(copy.originItemId).toBe(item.id)
    expect(copy.content).toBe('Be terse.')
    expect(copy.isDirty).toBe(false)

    // Not visible from the other project's local-copy list (AC: a project's
    // local copy never touches any other project's copy).
    const otherCopies = (await invoke('library:list-local-copies', {
      projectPath: OTHER_PROJECT_PATH
    })) as LocalLibraryCopy[]
    expect(otherCopies).toHaveLength(0)

    // Global item itself is untouched by the copy.
    const globalItem = (await invoke('library:get-item', { id: item.id })) as LibraryItem
    expect(globalItem.version).toBe(1)
    expect(globalItem.content).toBe('Be terse.')
  })

  it('keeps the copy a project already has, with what was changed in it', async () => {
    const item = (await invoke('library:create-item', { input: { kind: 'persona', name: 'r', content: 'a' } })) as LibraryItem
    const params = { projectPath: PROJECT_PATH, itemId: item.id }
    const copy = (await invoke('library:copy-item-into-project', params)) as LocalLibraryCopy
    await invoke('library:update-local-copy', { projectPath: PROJECT_PATH, copyId: copy.id, content: 'mine' })
    expect(await invoke('library:copy-item-into-project', params)).toMatchObject({ id: copy.id, content: 'mine' })
    expect(await invoke('library:list-local-copies', { projectPath: PROJECT_PATH })).toHaveLength(1)
  })

  it('throws a clear error when the origin item does not exist', async () => {
    await expect(
      invoke('library:copy-item-into-project', { projectPath: PROJECT_PATH, itemId: 'missing-id' })
    ).rejects.toThrow(/Library item not found/)
  })
})

describe('library:update-local-copy', () => {
  it("edits only this project's local copy, never the global item or another project's copy", async () => {
    const item = (await invoke('library:create-item', {
      input: { kind: 'tool', name: 'linter', content: 'pin:1.2.0' }
    })) as LibraryItem
    const copy = (await invoke('library:copy-item-into-project', {
      projectPath: PROJECT_PATH,
      itemId: item.id
    })) as LocalLibraryCopy
    const otherCopy = (await invoke('library:copy-item-into-project', {
      projectPath: OTHER_PROJECT_PATH,
      itemId: item.id
    })) as LocalLibraryCopy

    const updated = (await invoke('library:update-local-copy', {
      projectPath: PROJECT_PATH,
      copyId: copy.id,
      content: 'pin:1.3.0-local'
    })) as LocalLibraryCopy

    expect(updated.content).toBe('pin:1.3.0-local')
    expect(updated.isDirty).toBe(true)

    // Global item: untouched (AC: editing a local copy never touches the
    // global item).
    const globalItem = (await invoke('library:get-item', { id: item.id })) as LibraryItem
    expect(globalItem.content).toBe('pin:1.2.0')
    expect(globalItem.version).toBe(1)

    // Other project's copy: untouched (AC: ...or any other project's copy).
    const otherFetched = (await invoke('library:get-local-copy', {
      projectPath: OTHER_PROJECT_PATH,
      copyId: otherCopy.id
    })) as LocalLibraryCopy
    expect(otherFetched.content).toBe('pin:1.2.0')
    expect(otherFetched.isDirty).toBe(false)
  })

  it('rejects empty content with a clear error, not a silent partial write', async () => {
    const item = (await invoke('library:create-item', {
      input: { kind: 'tool', name: 'linter2', content: 'v1' }
    })) as LibraryItem
    const copy = (await invoke('library:copy-item-into-project', {
      projectPath: PROJECT_PATH,
      itemId: item.id
    })) as LocalLibraryCopy

    await expect(
      invoke('library:update-local-copy', { projectPath: PROJECT_PATH, copyId: copy.id, content: '' })
    ).rejects.toThrow(/content must be a non-empty string/)

    const stillOriginal = (await invoke('library:get-local-copy', {
      projectPath: PROJECT_PATH,
      copyId: copy.id
    })) as LocalLibraryCopy
    expect(stillOriginal.content).toBe('v1')
    expect(stillOriginal.isDirty).toBe(false)
  })

  it('throws a clear error for an unknown copy id', async () => {
    await expect(
      invoke('library:update-local-copy', {
        projectPath: PROJECT_PATH,
        copyId: 'missing',
        content: 'x'
      })
    ).rejects.toThrow(/Local library copy not found/)
  })
})

describe('library:publish-local-copy-back', () => {
  it('only publishes on an explicit call — a local edit alone never bumps the global item', async () => {
    const item = (await invoke('library:create-item', {
      input: { kind: 'rule', name: 'r', content: 'v1' }
    })) as LibraryItem
    const copy = (await invoke('library:copy-item-into-project', {
      projectPath: PROJECT_PATH,
      itemId: item.id
    })) as LocalLibraryCopy

    await invoke('library:update-local-copy', {
      projectPath: PROJECT_PATH,
      copyId: copy.id,
      content: 'v2 from project'
    })

    // Implicit: the update alone must not have published.
    const afterEditOnly = (await invoke('library:get-item', { id: item.id })) as LibraryItem
    expect(afterEditOnly.version).toBe(1)
    expect(afterEditOnly.content).toBe('v1')

    // Explicit publish-back call.
    const result = (await invoke('library:publish-local-copy-back', {
      projectPath: PROJECT_PATH,
      copyId: copy.id
    })) as { item: LibraryItem; copy: LocalLibraryCopy }

    expect(result.item.version).toBe(2)
    expect(result.item.content).toBe('v2 from project')
    expect(result.copy.isDirty).toBe(false)

    const afterPublish = (await invoke('library:get-item', { id: item.id })) as LibraryItem
    expect(afterPublish.version).toBe(2)
    expect(afterPublish.content).toBe('v2 from project')
  })

  it('throws a clear error when the copy does not exist', async () => {
    await expect(
      invoke('library:publish-local-copy-back', { projectPath: PROJECT_PATH, copyId: 'missing' })
    ).rejects.toThrow(/Local library copy not found/)
  })

  it('fails a publish whose copy has fallen behind the global item (concurrency check)', async () => {
    const item = (await invoke('library:create-item', {
      input: { kind: 'skill', name: 'shared', content: 'v1' }
    })) as LibraryItem
    const copyA = (await invoke('library:copy-item-into-project', {
      projectPath: PROJECT_PATH,
      itemId: item.id
    })) as LocalLibraryCopy
    const copyB = (await invoke('library:copy-item-into-project', {
      projectPath: OTHER_PROJECT_PATH,
      itemId: item.id
    })) as LocalLibraryCopy

    await invoke('library:update-local-copy', { projectPath: PROJECT_PATH, copyId: copyA.id, content: 'from A' })
    await invoke('library:update-local-copy', {
      projectPath: OTHER_PROJECT_PATH,
      copyId: copyB.id,
      content: 'from B'
    })

    await invoke('library:publish-local-copy-back', { projectPath: PROJECT_PATH, copyId: copyA.id })

    await expect(
      invoke('library:publish-local-copy-back', { projectPath: OTHER_PROJECT_PATH, copyId: copyB.id })
    ).rejects.toThrow(/moved to version/)

    const globalItem = (await invoke('library:get-item', { id: item.id })) as LibraryItem
    expect(globalItem.content).toBe('from A')
  })
})

describe('library:suggest-content', () => {
  it('rejects an invalid kind before reaching the assistant', async () => {
    await expect(
      invoke('library:suggest-content', {
        kind: 'not-a-kind',
        currentContent: '',
        instruction: 'draft something'
      })
    ).rejects.toThrow(/Invalid library item kind/)
  })

  it('rejects an empty instruction before reaching the assistant', async () => {
    await expect(
      invoke('library:suggest-content', { kind: 'skill', currentContent: '', instruction: '  ' })
    ).rejects.toThrow(/instruction must be a non-empty string/)
  })

  it('resolves with ok:false (never throws, never applies anything) when no provider is configured', async () => {
    const result = (await invoke('library:suggest-content', {
      kind: 'skill',
      currentContent: 'existing content',
      instruction: 'make it clearer'
    })) as { ok: boolean; content?: string; message?: string }

    expect(result.ok).toBe(false)
    expect(result.content).toBeUndefined()
    expect(result.message).toMatch(/no.*provider.*configured/i)

    // Confirms the assistant call alone never touches the library model —
    // the global item is untouched (AC: never applied without approval).
    const items = (await invoke('library:list-items', {})) as LibraryItem[]
    expect(items).toHaveLength(0)
  })
})

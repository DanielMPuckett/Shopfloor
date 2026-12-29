import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, it, expect, vi } from 'vitest'
import { getDatabase } from '../db/database'
import {
  createLibraryItem,
  getLibraryItem,
  listLibraryItems,
  copyLibraryItemIntoProject,
  getLocalCopy,
  listLocalCopies,
  listLocalCopiesForOrigin,
  updateLocalCopy,
  publishLocalCopyBack,
  updateLibraryItem,
  takeNewVersion,
  listProjectsWithItem
} from '../library/library-service'

vi.mock('electron', () => ({
  app: {
    getPath: vi.fn(() => ':memory:')
  }
}))

function makeDbs() {
  return {
    globalDb: getDatabase(':memory:', 'global'),
    projectDb: getDatabase(':memory:', 'project')
  }
}

describe('createLibraryItem / getLibraryItem / listLibraryItems', () => {
  it('creates an item at version 1 and reads it back', () => {
    const { globalDb } = makeDbs()

    const item = createLibraryItem(globalDb, { kind: 'rule', name: 'no-any', content: 'Avoid `any`.' })

    expect(item.version).toBe(1)
    expect(item.kind).toBe('rule')
    expect(item.name).toBe('no-any')

    const fetched = getLibraryItem(globalDb, item.id)
    expect(fetched).toEqual(item)

    globalDb.close()
  })

  it('rejects a duplicate (kind, name) pair', () => {
    const { globalDb } = makeDbs()
    createLibraryItem(globalDb, { kind: 'skill', name: 'dup', content: 'a' })

    expect(() => createLibraryItem(globalDb, { kind: 'skill', name: 'dup', content: 'b' })).toThrow()

    globalDb.close()
  })

  it('rejects an invalid kind at the schema level', () => {
    const { globalDb } = makeDbs()

    expect(() =>
      globalDb
        .prepare(
          `INSERT INTO library_items (id, kind, name, content, version, created_at, updated_at)
           VALUES (?, 'not-a-kind', 'x', 'y', 1, ?, ?)`
        )
        .run(crypto.randomUUID(), Date.now(), Date.now())
    ).toThrow()

    globalDb.close()
  })

  it('lists items filtered by kind', () => {
    const { globalDb } = makeDbs()
    createLibraryItem(globalDb, { kind: 'rule', name: 'r1', content: 'a' })
    createLibraryItem(globalDb, { kind: 'prompt', name: 'p1', content: 'b' })

    expect(listLibraryItems(globalDb, 'rule').map((i) => i.name)).toEqual(['r1'])
    expect(listLibraryItems(globalDb).length).toBe(2)

    globalDb.close()
  })
})

describe('copyLibraryItemIntoProject', () => {
  it('copies the item content and current version into the project DB', () => {
    const { globalDb, projectDb } = makeDbs()
    const item = createLibraryItem(globalDb, { kind: 'persona', name: 'reviewer', content: 'Be terse.' })

    const copy = copyLibraryItemIntoProject(globalDb, projectDb, item.id)

    expect(copy.originItemId).toBe(item.id)
    expect(copy.originVersion).toBe(1)
    expect(copy.kind).toBe('persona')
    expect(copy.name).toBe('reviewer')
    expect(copy.content).toBe('Be terse.')
    expect(copy.isDirty).toBe(false)

    expect(getLocalCopy(projectDb, copy.id)).toEqual(copy)

    globalDb.close()
    projectDb.close()
  })

  it('throws when the origin item does not exist', () => {
    const { globalDb, projectDb } = makeDbs()

    expect(() => copyLibraryItemIntoProject(globalDb, projectDb, 'missing-id')).toThrow()

    globalDb.close()
    projectDb.close()
  })
})

describe('updateLocalCopy', () => {
  it('edits content and marks the copy dirty', () => {
    const { globalDb, projectDb } = makeDbs()
    const item = createLibraryItem(globalDb, { kind: 'tool', name: 'linter', content: 'pin:1.2.0' })
    const copy = copyLibraryItemIntoProject(globalDb, projectDb, item.id)

    const updated = updateLocalCopy(projectDb, copy.id, 'pin:1.3.0-local')

    expect(updated.content).toBe('pin:1.3.0-local')
    expect(updated.isDirty).toBe(true)
    expect(getLocalCopy(projectDb, copy.id)?.isDirty).toBe(true)

    globalDb.close()
    projectDb.close()
  })
})

describe('publishLocalCopyBack', () => {
  it('bumps the global item version and clears the local dirty flag', () => {
    const { globalDb, projectDb } = makeDbs()
    const item = createLibraryItem(globalDb, { kind: 'rule', name: 'r', content: 'v1' })
    const copy = copyLibraryItemIntoProject(globalDb, projectDb, item.id)
    updateLocalCopy(projectDb, copy.id, 'v2 from project')

    const result = publishLocalCopyBack(globalDb, projectDb, copy.id)

    expect(result.item.version).toBe(2)
    expect(result.item.content).toBe('v2 from project')
    expect(result.copy.originVersion).toBe(2)
    expect(result.copy.isDirty).toBe(false)

    expect(getLibraryItem(globalDb, item.id)?.content).toBe('v2 from project')
    expect(getLocalCopy(projectDb, copy.id)?.isDirty).toBe(false)

    globalDb.close()
    projectDb.close()
  })

  it('fails the second of two racing publishes instead of silently clobbering the first', () => {
    // Two project copies of the same origin item — simulates two different
    // projects (or two sessions) each with their own local copy taken at the
    // same origin version, both editing independently and both trying to
    // publish back.
    const { globalDb, projectDb } = makeDbs()
    const otherProjectDb = getDatabase(':memory:', 'project')

    const item = createLibraryItem(globalDb, { kind: 'skill', name: 'shared-skill', content: 'v1' })
    const copyA = copyLibraryItemIntoProject(globalDb, projectDb, item.id)
    const copyB = copyLibraryItemIntoProject(globalDb, otherProjectDb, item.id)

    updateLocalCopy(projectDb, copyA.id, 'from A')
    updateLocalCopy(otherProjectDb, copyB.id, 'from B')

    // A publishes first — succeeds, bumps the global item out from under B.
    const resultA = publishLocalCopyBack(globalDb, projectDb, copyA.id)
    expect(resultA.item.version).toBe(2)
    expect(resultA.item.content).toBe('from A')

    // B's copy is still pinned to origin v1, but the global item is now at
    // v2 — B's publish must fail cleanly rather than overwrite A's change.
    expect(() => publishLocalCopyBack(globalDb, otherProjectDb, copyB.id)).toThrow(
      /moved to version 2.*synced at version 1/
    )

    // A's published content survives untouched — B's publish never landed.
    expect(getLibraryItem(globalDb, item.id)?.content).toBe('from A')
    expect(getLibraryItem(globalDb, item.id)?.version).toBe(2)
    // B's local copy is still dirty — its edit wasn't lost, just not published.
    expect(getLocalCopy(otherProjectDb, copyB.id)?.isDirty).toBe(true)

    globalDb.close()
    projectDb.close()
    otherProjectDb.close()
  })
})

describe('listLocalCopies / listLocalCopiesForOrigin', () => {
  it('filters by kind and by origin item', () => {
    const { globalDb, projectDb } = makeDbs()
    const itemA = createLibraryItem(globalDb, { kind: 'rule', name: 'a', content: '1' })
    const itemB = createLibraryItem(globalDb, { kind: 'skill', name: 'b', content: '2' })

    copyLibraryItemIntoProject(globalDb, projectDb, itemA.id)
    copyLibraryItemIntoProject(globalDb, projectDb, itemA.id)
    copyLibraryItemIntoProject(globalDb, projectDb, itemB.id)

    expect(listLocalCopies(projectDb, 'rule')).toHaveLength(2)
    expect(listLocalCopies(projectDb)).toHaveLength(3)
    expect(listLocalCopiesForOrigin(projectDb, itemA.id)).toHaveLength(2)

    globalDb.close()
    projectDb.close()
  })
})

describe('new versions in the library', () => {
  it('a change makes a new version, and leaves the copies alone', () => {
    const { globalDb, projectDb } = makeDbs()
    const item = createLibraryItem(globalDb, { kind: 'skill', name: 's', content: 'one' })
    const copy = copyLibraryItemIntoProject(globalDb, projectDb, item.id)
    expect(updateLibraryItem(globalDb, item.id, 'one', 1).version).toBe(1)
    expect(updateLibraryItem(globalDb, item.id, 'two', 1)).toMatchObject({ content: 'two', version: 2 })
    expect(getLibraryItem(globalDb, item.id)).toMatchObject({ content: 'two', version: 2 })
    expect(getLocalCopy(projectDb, copy.id)).toEqual(copy)
    // Someone who still has version 1 open doesn't undo version 2
    expect(() => updateLibraryItem(globalDb, item.id, 'three', 1)).toThrow(/version 2/)
    expect(getLibraryItem(globalDb, item.id)?.content).toBe('two')
  })

  it('a project takes the version that the person looked at, and only that one', () => {
    const { globalDb, projectDb } = makeDbs()
    const item = createLibraryItem(globalDb, { kind: 'skill', name: 's', content: 'one' })
    const copy = copyLibraryItemIntoProject(globalDb, projectDb, item.id)
    updateLibraryItem(globalDb, item.id, 'two', 1)
    const changed = updateLocalCopy(projectDb, copy.id, 'mine')
    expect(() => takeNewVersion(globalDb, projectDb, copy, 2)).toThrow(/Look at the changes again/)
    expect(() => takeNewVersion(globalDb, projectDb, changed, 1)).toThrow(/Look at the changes again/)
    expect(getLocalCopy(projectDb, copy.id)?.content).toBe('mine')
    expect(takeNewVersion(globalDb, projectDb, changed, 2)).toMatchObject({ content: 'two', originVersion: 2, isDirty: false })
    expect(getLocalCopy(projectDb, copy.id)).toMatchObject({ id: copy.id, content: 'two', originVersion: 2, isDirty: false })
  })

  it('lists every project with its copy, also when one of them cannot be read', () => {
    const { globalDb, projectDb } = makeDbs()
    const folders = ['has it', 'does not', 'broken'].map(() => mkdtempSync(join(tmpdir(), 'shopfloor-library-')))
    const dbs = [projectDb, makeDbs().projectDb]
    const item = createLibraryItem(globalDb, { kind: 'skill', name: 's', content: 'one' })
    const copy = copyLibraryItemIntoProject(globalDb, projectDb, item.id)
    const gone = join(folders[0], 'gone')
    const listed = listProjectsWithItem(
      [...folders, gone].map((path, i) => ({ id: `${i}`, name: `p${i}`, path })),
      item.id,
      (path) => {
        const db = dbs.at(folders.indexOf(path))
        if (path === folders[2] || db == null) throw new Error('not a database')
        return db
      }
    )
    expect(listed.map((p) => p.copy)).toEqual([copy, null, null, null])
    expect(listed.map((p) => p.problem)).toEqual([undefined, undefined, 'not a database', expect.stringMatching(/not there/)])
    expect(existsSync(gone)).toBe(false)
    for (const folder of folders) rmSync(folder, { recursive: true })
  })
})

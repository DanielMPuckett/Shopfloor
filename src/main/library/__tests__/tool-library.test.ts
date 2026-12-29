import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { itemProblem } from '../../../shared/item-types'
import { entryProblem, LIBRARY_KINDS, type LibraryEntry } from '../../../shared/library/kinds'
import { approveDraft, changeEntry, copyEntry, createEntry, deleteEntry, entryText, EntryInUse, findUses, getEntry, importEntry, keptEntries, libraryRoots, listEntries, updateDesign, updateDesigns, type LibraryRoots } from '../tool-library'

let dir: string
let project: string
let roots: LibraryRoots
const pins = [{ number: '1', name: 'Out', kind: 'output' }]
const sensor = { kind: 'part', name: 'Soil sensor', value: { prefix: 'U', pins } }

beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'tool-library-')))
  project = join(dir, 'project')
  mkdirSync(project)
  execFileSync('git', ['init', '-q', project])
  roots = { project: libraryRoots(project).project, user: join(dir, 'user') }
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

const design = (entry: LibraryEntry): string => `# Mine\nname: Door\nlibrary:\n  part:\n    ${entry.id}:\n      name: ${entry.name}\n      version: ${entry.version}\n      value: ${JSON.stringify(entry.value)}\nparts: [] # none yet\n`

describe('built-in entries', () => {
  it.each(Object.values(LIBRARY_KINDS))('are all right: $plural', (kind) => {
    expect(kind.builtIn.map((e) => entryProblem(kind.id, e)).filter(Boolean)).toEqual([])
    expect(new Set(kind.builtIn.map((e) => e.id)).size).toBe(kind.builtIn.length)
    expect(kind.schema.safeParse(kind.empty()).success).toBe(true)
  })

  it('are parts that other tools can receive', () => {
    for (const { id, name, version, value } of LIBRARY_KINDS.part.builtIn) expect(itemProblem({ type: 'part', value: { id, name, version, ...value } })).toBeNull()
  })

  it('can be copied, and not changed or deleted', async () => {
    const led = getEntry(roots, 'built-in', 'part', 'led') as LibraryEntry
    expect(() => changeEntry(roots, { ...led, name: 'x' })).toThrow('Make a copy of it instead')
    await expect(deleteEntry(roots, led, [])).rejects.toThrow('Make a copy of it instead')
    expect(copyEntry(roots, led, 'project')).toMatchObject({ name: 'LED copy', version: 1, place: 'project', value: led.value })
    expect(copyEntry(roots, led, 'user')).toMatchObject({ name: 'LED copy 2', place: 'user' })
  })
})

describe('an entry', () => {
  it('is a readable file in the project or in the user’s library', () => {
    const mine = createEntry(roots, 'project', sensor)
    const everywhere = createEntry(roots, 'user', { ...sensor, name: 'Relay' })
    expect(mine.id).toMatch(/^soil-sensor-[0-9a-f]{6}$/)
    expect(readFileSync(join(project, 'shopfloor-library', 'parts', `${mine.id}.yaml`), 'utf8')).toBe(
      'kind: part\nname: Soil sensor\nversion: 1\nvalue:\n  prefix: U\n  pins:\n    - number: "1"\n      name: Out\n      kind: output\n'
    )
    const { entries, problems } = listEntries(roots, 'part')
    expect(entries.filter((e) => e.place !== 'built-in')).toEqual([everywhere, mine])
    expect(problems).toEqual([])
    expect(listEntries({ user: roots.user }, 'part').entries.some((e) => e.id === mine.id)).toBe(false)
  })

  it('gets a new version for each change, and no change is lost', () => {
    const first = createEntry(roots, 'project', sensor)
    expect(changeEntry(roots, first)).toEqual(first)
    const second = changeEntry(roots, { ...first, name: 'Wet soil sensor' })
    expect(second).toEqual({ ...first, name: 'Wet soil sensor', version: 2 })
    expect(() => changeEntry(roots, { ...first, name: 'Other' })).toThrow('changed to version 2 in the meantime')
    expect(getEntry(roots, 'project', 'part', first.id)).toEqual(second)
  })

  it('comes back the same from an exported file, also in another kind of text', () => {
    const exported = createEntry(roots, 'project', sensor)
    expect(importEntry(roots, 'user', 'part', entryText(exported))).toEqual({ ...exported, id: expect.not.stringMatching(exported.id) as string, place: 'user' })
    expect(importEntry(roots, 'user', 'part', JSON.stringify({ ...sensor, version: 4 })).version).toBe(1)
  })

  it.each([
    ['no name', { ...sensor, name: ' ' }, 'needs a name'],
    ['no pins', { ...sensor, value: { pins: [] } }, 'at least one pin'],
    ['two pins with one number', { ...sensor, value: { pins: [...pins, ...pins] } }, 'Two pins have the number 1'],
    ['a pin that is wrong', { ...sensor, value: { pins: [{ number: '1', name: '', kind: 'x' }] } }, '"pins.0.kind"'],
    ['something unknown in it', { ...sensor, value: { pins, colour: 'red' } }, 'colour']
  ])('is refused with %s', (_, entry, message) => {
    expect(() => createEntry(roots, 'project', entry)).toThrow(message)
    expect(existsSync(join(project, 'shopfloor-library'))).toBe(false)
  })

  it('never leaves its folder', () => {
    expect(() => getEntry(roots, 'user', 'part', '../../secret')).toThrow('small letters')
    expect(() => listEntries(roots, 'nope')).toThrow('no library of "nope"')
  })

  it('that can’t be read is named, and the others still work', () => {
    const good = createEntry(roots, 'user', sensor)
    const folder = join(roots.user, 'parts')
    writeFileSync(join(folder, 'broken.yaml'), 'kind: [')
    writeFileSync(join(folder, 'other.yaml'), 'kind: shape\nname: x\nversion: 1\nvalue: {}\n')
    const { entries, problems } = listEntries(roots, 'part')
    expect(entries).toContainEqual(good)
    expect(problems.map((p) => p.file)).toEqual([join(folder, 'broken.yaml'), join(folder, 'other.yaml')])
    expect(problems[1].problem).toBe('This is a shape, not a part.')
  })
})

describe('a design', () => {
  it('keeps the version it was made with until somebody updates it', async () => {
    const first = createEntry(roots, 'project', sensor)
    const file = join(project, 'door.circuit.yaml')
    writeFileSync(file, design(first))
    expect((await findUses([project], first)).uses).toEqual([{ project, file: 'door.circuit.yaml', version: 1 }])

    const second = changeEntry(roots, { ...first, value: { ...sensor.value, value: 'Capacitive' } })
    expect(keptEntries(readFileSync(file, 'utf8'))).toEqual([{ kind: 'part', id: first.id, name: first.name, version: 1, value: first.value }])
    expect((await findUses([project], second)).uses).toMatchObject([{ version: 1, differs: entryText(first) }])

    writeFileSync(file, updateDesign(readFileSync(file, 'utf8'), second))
    expect((await findUses([project], second)).uses).toEqual([{ project, file: 'door.circuit.yaml', version: 2 }])
    const text = readFileSync(file, 'utf8')
    expect(text).toContain('# Mine\nname: Door\n')
    expect(text).toContain('parts: [] # none yet\n')
  })

  it('is updated only while everything is as the person saw it', async () => {
    const first = createEntry(roots, 'project', sensor)
    const file = join(project, 'door.circuit.yaml')
    writeFileSync(file, design(first))
    const second = changeEntry(roots, { ...first, name: 'Wet sensor' })
    const seen = await findUses([project], second)
    const third = changeEntry(roots, { ...second, name: 'Dry sensor' })
    await expect(updateDesigns(roots, second, [project], seen.text, seen.uses)).rejects.toThrow('changed in the meantime')
    const now = await findUses([project], third)
    await updateDesigns(roots, third, [project], now.text, now.uses)
    expect(keptEntries(readFileSync(file, 'utf8'))).toMatchObject([{ name: 'Dry sensor', version: 3 }])
    await expect(updateDesigns(roots, third, [project], now.text, now.uses)).rejects.toThrow('changed in the meantime')
  })

  it('without the entry is not updated', () => {
    const entry = createEntry(roots, 'project', sensor)
    expect(() => updateDesign('name: Door\n', entry)).toThrow('doesn\'t use "Soil sensor"')
  })
})

describe('a draft by an agent', () => {
  it('can’t be used before a person has looked at it', () => {
    const draft = createEntry(roots, 'project', { ...sensor, draft: { madeBy: 'Claude' } })
    expect(getEntry(roots, 'project', 'part', draft.id)).toEqual(draft)
    expect(() => updateDesign(design(draft), draft)).toThrow('is a draft by Claude')
    // Neither a change nor a copy counts as a review
    const changed = changeEntry(roots, { ...draft, name: 'Changed' })
    expect(changed.draft).toEqual({ madeBy: 'Claude' })
    expect(copyEntry(roots, changed, 'user').draft).toEqual({ madeBy: 'Claude' })
    expect(importEntry(roots, 'user', 'part', entryText(changed)).draft).toEqual({ madeBy: 'Claude' })

    expect(() => approveDraft(roots, draft)).toThrow('changed in the meantime')
    const approved = approveDraft(roots, changed)
    expect(approved.draft).toBeUndefined()
    expect(getEntry(roots, 'project', 'part', draft.id)).toEqual(approved)
    expect(updateDesign(design(approved), approved)).toContain('Changed')
  })
})

describe('deleting', () => {
  it('says where an entry is used, and waits for a yes', async () => {
    const entry = createEntry(roots, 'user', sensor)
    mkdirSync(join(project, 'boards'))
    writeFileSync(join(project, 'boards', 'door.circuit.yaml'), design(entry))
    const refused = await deleteEntry(roots, entry, [project]).catch((err: unknown) => err)
    expect(refused).toBeInstanceOf(EntryInUse)
    expect((refused as EntryInUse).found.uses).toMatchObject([{ project, file: 'boards/door.circuit.yaml' }])
    expect(getEntry(roots, 'user', 'part', entry.id)).toEqual(entry)

    await deleteEntry(roots, entry, [project], true)
    expect(getEntry(roots, 'user', 'part', entry.id)).toBeNull()
    expect(keptEntries(readFileSync(join(project, 'boards', 'door.circuit.yaml'), 'utf8'))).toHaveLength(1)
  })

  it('also waits when a project or a design can’t be read', async () => {
    const entry = createEntry(roots, 'user', sensor)
    writeFileSync(join(project, 'x.circuit.yaml'), 'library: [')
    const { uses, unread } = await findUses([project, join(dir, 'gone')], entry)
    expect(uses).toEqual([])
    expect(unread).toHaveLength(2)
    await expect(deleteEntry(roots, entry, [project])).rejects.toThrow('could not be read')
  })

  it('does it at once when nothing uses the entry', async () => {
    await deleteEntry(roots, createEntry(roots, 'project', sensor), [project])
    expect(readdirSync(join(project, 'shopfloor-library', 'parts'))).toEqual([])
  })
})

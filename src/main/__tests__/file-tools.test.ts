import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createFileTools } from '../mcp/file-tools'
import { defined } from '../../shared/testing/defined'

let base: string
let root: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'shopfloor-file-tools-'))
  root = join(base, 'project')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src', 'a.txt'), 'one two one')
  writeFileSync(join(base, 'secret.txt'), 'secret')
})

afterEach(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }))

async function use(name: string, args: Record<string, unknown>): Promise<string> {
  return (await defined(createFileTools(root).find((tool) => tool.name === name)).call(args)).content
}

describe('file tools', () => {
  it('list, read, write and edit files in the project', async () => {
    expect(await use('list_files', {})).toBe('src/')
    expect(await use('read_file', { path: 'src/a.txt' })).toBe('one two one')

    await use('write_file', { path: 'new/deep/b.txt', content: 'hello' })
    expect(readFileSync(join(root, 'new/deep/b.txt'), 'utf8')).toBe('hello')

    await use('edit_file', { path: 'src/a.txt', old_text: 'two', new_text: '$& $1' })
    expect(readFileSync(join(root, 'src/a.txt'), 'utf8')).toBe('one $& $1 one')
  })

  it("don't tell the model to write a dot for the project folder, which it puts before file names too", () => {
    for (const tool of createFileTools(tmpdir())) expect(JSON.stringify(tool.inputSchema)).not.toMatch(/ \.[ "]/)
  })

  it('leaves the file alone when the text to replace is missing or not unique', async () => {
    expect(await use('edit_file', { path: 'src/a.txt', old_text: 'three', new_text: 'x' })).toMatch(/not found/)
    expect(await use('edit_file', { path: 'src/a.txt', old_text: 'one', new_text: 'x' })).toMatch(/occurs 2 times/)
    expect(readFileSync(join(root, 'src/a.txt'), 'utf8')).toBe('one two one')
  })

  it.each(['../secret.txt', 'src/../../secret.txt', '.git/config', '.GIT/hooks/pre-commit'])('refuse %s', async (path) => {
    expect(await use('read_file', { path })).toMatch(/outside the project/)
    expect(await use('write_file', { path, content: 'x' })).toMatch(/outside the project/)
  })

  it('refuse an absolute path elsewhere', async () => {
    expect(await use('write_file', { path: join(base, 'secret.txt'), content: 'x' })).toMatch(/outside the project/)
    expect(readFileSync(join(base, 'secret.txt'), 'utf8')).toBe('secret')
  })

  // Making a link needs extra rights on Windows.
  it.skipIf(process.platform === 'win32')('do not follow a link out of the project', async () => {
    symlinkSync(base, join(root, 'out'))
    symlinkSync(join(base, 'not-there-yet.txt'), join(root, 'dangling'))
    expect(await use('read_file', { path: 'out/secret.txt' })).toMatch(/outside the project/)
    expect(await use('write_file', { path: 'dangling', content: 'x' })).toMatch(/outside the project/)
  })
})

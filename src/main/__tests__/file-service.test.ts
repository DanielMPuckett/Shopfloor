import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  listTree,
  readFile,
  readFileAtHead,
  writeFile,
  createFile,
  deleteFile,
  renameFile,
  resolveScoped,
  ScopeViolationError
} from '../files/file-service'

function makeTmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'shopfloor-files-test-'))
}

function initGitRepo(dir: string): void {
  execFileSync('git', ['init', '-q'], { cwd: dir })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir })
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir })
}

function commitAll(dir: string, message: string): void {
  execFileSync('git', ['add', '-A'], { cwd: dir })
  execFileSync('git', ['commit', '-q', '-m', message], { cwd: dir })
}

describe('file-service', () => {
  let tmpDir: string

  beforeEach(() => {
    tmpDir = makeTmpDir()
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5 })
  })

  describe('resolveScoped', () => {
    it('resolves a relative path inside the root', () => {
      const resolved = resolveScoped(tmpDir, 'src/main.ts')
      expect(resolved).toBe(join(tmpDir, 'src', 'main.ts'))
    })

    it('throws ScopeViolationError for a path that escapes the root', () => {
      expect(() => resolveScoped(tmpDir, '../../etc/passwd')).toThrow(ScopeViolationError)
    })
  })

  describe('listTree', () => {
    it('lists nested files and folders, folders first, alphabetically', () => {
      mkdirSync(join(tmpDir, 'src'), { recursive: true })
      writeFileSync(join(tmpDir, 'src', 'b.ts'), 'b')
      writeFileSync(join(tmpDir, 'src', 'a.ts'), 'a')
      writeFileSync(join(tmpDir, 'README.md'), '# readme')

      const tree = listTree(tmpDir)
      expect(tree.map((n) => n.name)).toEqual(['src', 'README.md'])
      const srcNode = tree.find((n) => n.name === 'src')
      expect(srcNode?.kind).toBe('folder')
      expect(srcNode?.children?.map((n) => n.name)).toEqual(['a.ts', 'b.ts'])
    })

    it('hides .git and node_modules', () => {
      mkdirSync(join(tmpDir, '.git'))
      mkdirSync(join(tmpDir, 'node_modules'))
      writeFileSync(join(tmpDir, 'index.ts'), '')

      const tree = listTree(tmpDir)
      expect(tree.map((n) => n.name)).toEqual(['index.ts'])
    })
  })

  describe('readFile', () => {
    it('reads text content', () => {
      writeFileSync(join(tmpDir, 'a.ts'), 'hello')
      const result = readFile(tmpDir, 'a.ts')
      expect(result).toEqual({ content: 'hello', binary: false })
    })

    it('flags a binary file (NUL byte) instead of returning its content', () => {
      writeFileSync(join(tmpDir, 'bin.dat'), Buffer.from([0, 1, 2, 3]))
      const result = readFile(tmpDir, 'bin.dat')
      expect(result.binary).toBe(true)
      expect(result.content).toBeNull()
    })
  })

  // ---------------------------------------------------------------------
  // AC: "A file edited and saved is actually written to disk at the
  // correct scoped path."
  // ---------------------------------------------------------------------
  describe('writeFile — AC: save reaches disk at the correct scoped path', () => {
    it('writes content to the exact scoped path, creating parent dirs', () => {
      writeFile(tmpDir, 'src/nested/new.ts', 'export const x = 1\n')
      const abs = join(tmpDir, 'src', 'nested', 'new.ts')
      expect(existsSync(abs)).toBe(true)
      expect(readFileSync(abs, 'utf8')).toBe('export const x = 1\n')
    })

    it('overwrites existing content at that path only, not elsewhere', () => {
      writeFileSync(join(tmpDir, 'keep.txt'), 'untouched')
      writeFileSync(join(tmpDir, 'target.txt'), 'old')
      writeFile(tmpDir, 'target.txt', 'new')
      expect(readFileSync(join(tmpDir, 'target.txt'), 'utf8')).toBe('new')
      expect(readFileSync(join(tmpDir, 'keep.txt'), 'utf8')).toBe('untouched')
    })

    it('refuses to write outside the scoped root', () => {
      expect(() => writeFile(tmpDir, '../escaped.txt', 'x')).toThrow(ScopeViolationError)
    })
  })

  describe('createFile / deleteFile / renameFile', () => {
    it('creates an empty file', () => {
      createFile(tmpDir, 'new-file.ts', 'file')
      expect(readFileSync(join(tmpDir, 'new-file.ts'), 'utf8')).toBe('')
    })

    it('refuses to create over an existing path', () => {
      writeFileSync(join(tmpDir, 'exists.ts'), 'x')
      expect(() => createFile(tmpDir, 'exists.ts', 'file')).toThrow()
    })

    it('deletes a file', () => {
      writeFileSync(join(tmpDir, 'gone.ts'), 'x')
      deleteFile(tmpDir, 'gone.ts')
      expect(existsSync(join(tmpDir, 'gone.ts'))).toBe(false)
    })

    it('renames a file to a new path', () => {
      writeFileSync(join(tmpDir, 'old.ts'), 'content')
      renameFile(tmpDir, 'old.ts', 'renamed/new.ts')
      expect(existsSync(join(tmpDir, 'old.ts'))).toBe(false)
      expect(readFileSync(join(tmpDir, 'renamed', 'new.ts'), 'utf8')).toBe('content')
    })
  })

  // ---------------------------------------------------------------------
  // AC: "The diff view correctly shows changes relative to the worktree's
  // git state after an agent run has touched files."
  // ---------------------------------------------------------------------
  describe('readFileAtHead — AC: diff source reflects git HEAD after a simulated agent-run touch', () => {
    it('returns the HEAD content, distinct from a modification made after the commit (simulating an agent run)', async () => {
      initGitRepo(tmpDir)
      writeFileSync(join(tmpDir, 'runner.ts'), 'export const original = true\n')
      commitAll(tmpDir, 'initial commit')

      // Simulate an agent run touching the file after HEAD was committed —
      // the on-disk content now differs from HEAD without a new commit.
      writeFileSync(join(tmpDir, 'runner.ts'), 'export const original = false\nexport const added = 1\n')

      const headContent = await readFileAtHead(tmpDir, 'runner.ts')
      const diskContent = readFile(tmpDir, 'runner.ts').content

      expect(headContent).toBe('export const original = true\n')
      expect(diskContent).toBe('export const original = false\nexport const added = 1\n')
      // The two differ — exactly what the DiffEditor's original/modified
      // sides need to render a real diff instead of a no-op comparison.
      expect(headContent).not.toBe(diskContent)
    })

    it('returns null for a file that is not tracked at HEAD (new/untracked)', async () => {
      initGitRepo(tmpDir)
      writeFileSync(join(tmpDir, 'tracked.ts'), 'x')
      commitAll(tmpDir, 'initial commit')
      writeFileSync(join(tmpDir, 'untracked.ts'), 'brand new')

      const headContent = await readFileAtHead(tmpDir, 'untracked.ts')
      expect(headContent).toBeNull()
    })

    it('returns null outside a git repo rather than throwing', async () => {
      writeFileSync(join(tmpDir, 'plain.ts'), 'x')
      const headContent = await readFileAtHead(tmpDir, 'plain.ts')
      expect(headContent).toBeNull()
    })
  })
})

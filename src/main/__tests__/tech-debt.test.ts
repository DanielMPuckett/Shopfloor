import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { detectLanguages } from '../tech-debt/language-detector'
import { projectTools, resolveTooling, saveToolingConfig, loadToolingConfig } from '../tech-debt/tooling-resolver'
import { checkTechDebt, getTechDebt } from '../tech-debt/tech-debt'
import { getDatabase } from '../db/database'

describe('detectLanguages', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shopfloor-tech-debt-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })

  it('detects JS/TS via package.json + tsconfig.json', () => {
    writeFileSync(join(dir, 'package.json'), '{}')
    writeFileSync(join(dir, 'tsconfig.json'), '{}')
    const languages = detectLanguages(dir)
    expect(languages).toContain('javascript')
    expect(languages).toContain('typescript')
  })

  it('detects Python via pyproject.toml', () => {
    writeFileSync(join(dir, 'pyproject.toml'), '')
    expect(detectLanguages(dir)).toEqual(['python'])
  })

  it('detects a mixed-language project via multiple manifests', () => {
    writeFileSync(join(dir, 'package.json'), '{}')
    writeFileSync(join(dir, 'go.mod'), 'module example')
    const languages = detectLanguages(dir)
    expect(languages).toContain('javascript')
    expect(languages).toContain('go')
  })

  it('falls back to extension census when no manifest is present', () => {
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'src', 'main.py'), 'print("hi")')
    expect(detectLanguages(dir)).toEqual(['python'])
  })

  it('returns an empty array for an empty/unknown project', () => {
    expect(detectLanguages(dir)).toEqual([])
  })

  it('ignores node_modules when falling back to extension census', () => {
    mkdirSync(join(dir, 'node_modules'))
    writeFileSync(join(dir, 'node_modules', 'ignored.py'), '')
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'src', 'main.go'), 'package main')
    expect(detectLanguages(dir)).toEqual(['go'])
  })
})

describe('resolveTooling', () => {
  it('maps each language to its default tool command', () => {
    const config = resolveTooling(['python', 'go'])
    expect(config.tools).toEqual([
      { language: 'python', command: 'ruff check . --output-format json' },
      { language: 'go', command: 'go vet ./...' }
    ])
  })

  it('de-duplicates javascript and typescript to a single ESLint entry', () => {
    const config = resolveTooling(['javascript', 'typescript'])
    expect(config.tools).toHaveLength(1)
    expect(config.tools[0].command).toBe('npx --no-install eslint . --format json')
  })

  it('returns no tools for an empty language list', () => {
    expect(resolveTooling([])).toEqual({ tools: [] })
  })
})

describe('tooling config persistence', () => {
  it('round-trips through the settings table', () => {
    const db = new Database(':memory:')
    db.exec(`CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)

    expect(loadToolingConfig(db)).toBeNull()

    const config = resolveTooling(['python'])
    saveToolingConfig(db, config)
    expect(loadToolingConfig(db)).toEqual(config)

    const updated = { tools: [{ language: 'python' as const, command: 'pylint .' }] }
    saveToolingConfig(db, updated)
    expect(loadToolingConfig(db)).toEqual(updated)

    db.close()
  })
})

describe('the tech debt of a project', () => {
  let dir: string
  let db: Database.Database

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shopfloor-debt-'))
    db = getDatabase(':memory:')
    writeFileSync(join(dir, 'lint.cjs'), "process.stdout.write(require('fs').readFileSync(process.argv[2], 'utf8'))")
    saveToolingConfig(db, { tools: [{ language: 'typescript', command: 'node lint.cjs js.json' }, { language: 'python', command: 'node lint.cjs py.json' }] })
    python()
  })
  afterEach(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })

  const eslint = (...found: Array<[file: string, rule: string, severity: 1 | 2]>): void =>
    writeFileSync(join(dir, 'js.json'), JSON.stringify(found.map(([filePath, ruleId, severity], i) => ({ filePath, messages: [{ line: i + 1, severity, ruleId, message: `${ruleId}!` }] }))))
  const python = (): void =>
    writeFileSync(join(dir, 'py.json'), JSON.stringify([{ filename: 'app.py', code: 'F401', message: 'Unused', location: { row: 3 } }]))
  const names = (problems: Array<{ file: string; rule: string }>): string[] => problems.map((p) => `${p.file} ${p.rule}`)

  it('groups the same rule in the same file, and shows errors first', async () => {
    eslint(['a.ts', 'semi', 1], ['a.ts', 'semi', 2], ['b.ts', 'semi', 1])
    expect(names(await checkTechDebt(db, dir))).toEqual(['a.ts semi', 'b.ts semi', 'app.py F401'])
    const debt = getTechDebt(db, dir)
    expect(debt.problems).toMatchObject([
      { file: 'a.ts', rule: 'semi', severity: 'error', line: 1, count: 2, message: 'semi!' },
      { file: 'app.py', count: 1 },
      { file: 'b.ts', severity: 'warning', count: 1 }
    ])
    expect(debt.checks).toEqual([{ at: expect.any(Number), errors: 1, warnings: 3, failures: [] }])
  })

  it('knows what is new, what is still there and what is gone', async () => {
    eslint(['a.ts', 'semi', 1], ['b.ts', 'semi', 1])
    await checkTechDebt(db, dir)
    db.exec('UPDATE debt_problems SET since = 5')
    eslint(['b.ts', 'semi', 1], ['c.ts', 'semi', 1])
    expect(names(await checkTechDebt(db, dir))).toEqual(['c.ts semi'])
    const { problems, checks } = getTechDebt(db, dir)
    expect(names(problems)).toEqual(['app.py F401', 'b.ts semi', 'c.ts semi'])
    expect(problems[1].since).toBe(5)
    expect(checks.map((c) => c.warnings)).toEqual([3, 3])
  })

  it('says that a check failed, and keeps the problems it could not look at', async () => {
    eslint(['a.ts', 'semi', 1])
    await checkTechDebt(db, dir)
    rmSync(join(dir, 'js.json'))
    writeFileSync(join(dir, 'py.json'), '[]')
    expect(await checkTechDebt(db, dir)).toEqual([])
    const { problems, checks } = getTechDebt(db, dir)
    expect(names(problems)).toEqual(['a.ts semi'])
    expect(checks[1].failures).toEqual([{ command: 'node lint.cjs js.json', reason: expect.stringContaining('ENOENT') }])
  })

  it('is checked once at a time', async () => {
    eslint()
    await Promise.all([checkTechDebt(db, dir), checkTechDebt(db, dir)])
    expect(getTechDebt(db, dir).checks).toHaveLength(1)
  })

  it('drops the problems of a tool that is no longer used', async () => {
    eslint(['a.ts', 'semi', 1])
    await checkTechDebt(db, dir)
    saveToolingConfig(db, { tools: [{ language: 'python', command: 'node lint.cjs py.json' }] })
    await checkTechDebt(db, dir)
    expect(names(getTechDebt(db, dir).problems)).toEqual(['app.py F401'])
  })

  it('has nothing to check until there is code', async () => {
    rmSync(dir, { recursive: true })
    mkdirSync(dir)
    saveToolingConfig(db, { tools: [] })
    expect(await checkTechDebt(db, dir)).toEqual([])
    expect(getTechDebt(db, dir)).toEqual({ canCheck: false, problems: [], checks: [] })
    writeFileSync(join(dir, 'go.mod'), '')
    expect(getTechDebt(db, dir).canCheck).toBe(true)
    expect(projectTools(db, dir)).toEqual(resolveTooling(['go']))
  })
})

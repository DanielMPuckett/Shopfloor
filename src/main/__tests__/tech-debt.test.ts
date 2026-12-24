import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import Database from 'better-sqlite3'
import { detectLanguages } from '../game/tech-debt/language-detector'
import { resolveTooling, saveToolingConfig, loadToolingConfig } from '../game/tech-debt/tooling-resolver'

describe('detectLanguages', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shopfloor-tech-debt-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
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
    expect(config.tools[0].command).toBe('npx eslint . --format json')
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

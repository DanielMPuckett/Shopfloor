import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { importClaudeDirectory, importCursorDirectory } from '../library/config-import'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shopfloor-config-import-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

describe('importClaudeDirectory', () => {
  it('parses this repo\'s own .claude/ directory as a real fixture', () => {
    // Uses the actual repo .claude/ dir — a convenient real fixture per the
    // handoff, read-only (nothing here is written back or imported anywhere).
    const repoClaudeDir = join(__dirname, '..', '..', '..', '.claude')
    const drafts = importClaudeDirectory(repoClaudeDir)

    const skillDrafts = drafts.filter(d => d.kind === 'skill')
    expect(skillDrafts.length).toBeGreaterThan(0)

    const backendEngineer = skillDrafts.find(d => d.name === 'backend-engineer')
    expect(backendEngineer).toBeDefined()
    expect(backendEngineer?.skipped).toBe(false)
    expect(backendEngineer?.content).toContain('Backend Engineer')

    // This repo has no .claude/agents/ directory — confirms the "missing
    // directory is not an error" behavior rather than silently guessing.
    expect(drafts.some(d => d.kind === 'persona')).toBe(false)
  })

  it('skips a malformed skill file (SKILL.md is a directory, not a file) but still imports the rest', () => {
    const claudeDir = makeTempDir()
    const skillsDir = join(claudeDir, 'skills')
    mkdirSync(skillsDir, { recursive: true })

    // Two good skills...
    mkdirSync(join(skillsDir, 'good-one'), { recursive: true })
    writeFileSync(
      join(skillsDir, 'good-one', 'SKILL.md'),
      '---\nname: good-one\ndescription: >\n  does a thing\n---\n\n# Good One\n\nBody text.'
    )
    mkdirSync(join(skillsDir, 'good-two'), { recursive: true })
    writeFileSync(join(skillsDir, 'good-two', 'SKILL.md'), 'No frontmatter, just body text here.')

    // ...and one broken skill: SKILL.md is itself a directory (EISDIR on read).
    mkdirSync(join(skillsDir, 'broken-one', 'SKILL.md'), { recursive: true })

    // ...and one broken skill: SKILL.md exists but is empty.
    mkdirSync(join(skillsDir, 'broken-empty'), { recursive: true })
    writeFileSync(join(skillsDir, 'broken-empty', 'SKILL.md'), '   \n  ')

    const drafts = importClaudeDirectory(claudeDir)
    expect(drafts).toHaveLength(4)

    const goodOne = drafts.find(d => d.sourcePath.includes('good-one'))
    expect(goodOne?.skipped).toBe(false)
    expect(goodOne?.name).toBe('good-one')
    expect(goodOne?.content).toContain('Body text.')

    const goodTwo = drafts.find(d => d.sourcePath.includes('good-two'))
    expect(goodTwo?.skipped).toBe(false)
    expect(goodTwo?.name).toBe('good-two') // falls back to directory name — no frontmatter
    expect(goodTwo?.content).toBe('No frontmatter, just body text here.')

    const brokenOne = drafts.find(d => d.sourcePath.includes('broken-one'))
    expect(brokenOne?.skipped).toBe(true)
    expect(brokenOne?.skipReason).toMatch(/Failed to read file/)

    const brokenEmpty = drafts.find(d => d.sourcePath.includes('broken-empty'))
    expect(brokenEmpty?.skipped).toBe(true)
    expect(brokenEmpty?.skipReason).toMatch(/empty/i)

    // The whole import did not abort — both good ones came through fine
    // alongside both skipped ones.
    expect(drafts.filter(d => !d.skipped)).toHaveLength(2)
    expect(drafts.filter(d => d.skipped)).toHaveLength(2)
  })

  it('imports agent definitions as persona drafts when .claude/agents/ exists', () => {
    const claudeDir = makeTempDir()
    const agentsDir = join(claudeDir, 'agents')
    mkdirSync(agentsDir, { recursive: true })
    writeFileSync(
      join(agentsDir, 'reviewer.md'),
      '---\nname: reviewer\ndescription: reviews things\n---\n\nYou are a reviewer.'
    )
    writeFileSync(join(agentsDir, 'broken.md'), '')

    const drafts = importClaudeDirectory(claudeDir)
    expect(drafts).toHaveLength(2)

    const good = drafts.find(d => d.name === 'reviewer')
    expect(good?.kind).toBe('persona')
    expect(good?.skipped).toBe(false)

    const broken = drafts.find(d => d.sourcePath.includes('broken.md'))
    expect(broken?.skipped).toBe(true)
  })

  it('returns no drafts, without throwing, when the .claude/ directory does not exist at all', () => {
    const emptyRoot = makeTempDir()
    const drafts = importClaudeDirectory(join(emptyRoot, 'does-not-exist'))
    expect(drafts).toEqual([])
  })
})

describe('importCursorDirectory', () => {
  it('parses .cursor/rules/* files and a bare .cursorrules file', () => {
    const root = makeTempDir()
    const rulesDir = join(root, '.cursor', 'rules')
    mkdirSync(rulesDir, { recursive: true })
    writeFileSync(join(rulesDir, 'no-any.mdc'), 'Never use `any`.')
    writeFileSync(join(root, '.cursorrules'), 'Legacy rules file content.')

    const drafts = importCursorDirectory(root)
    expect(drafts).toHaveLength(2)

    const ruleFile = drafts.find(d => d.name === 'no-any')
    expect(ruleFile?.kind).toBe('rule')
    expect(ruleFile?.skipped).toBe(false)
    expect(ruleFile?.content).toBe('Never use `any`.')

    const legacy = drafts.find(d => d.name === '.cursorrules')
    expect(legacy?.kind).toBe('rule')
    expect(legacy?.skipped).toBe(false)
    expect(legacy?.content).toBe('Legacy rules file content.')
  })

  it('skips an empty rule file but still imports the rest', () => {
    const root = makeTempDir()
    const rulesDir = join(root, '.cursor', 'rules')
    mkdirSync(rulesDir, { recursive: true })
    writeFileSync(join(rulesDir, 'good.mdc'), 'Good rule content.')
    writeFileSync(join(rulesDir, 'empty.mdc'), '')

    const drafts = importCursorDirectory(root)
    expect(drafts).toHaveLength(2)

    const good = drafts.find(d => d.name === 'good')
    expect(good?.skipped).toBe(false)

    const empty = drafts.find(d => d.name === 'empty')
    expect(empty?.skipped).toBe(true)
    expect(empty?.skipReason).toMatch(/empty/i)
  })

  it('returns no drafts when there is no .cursor/ dir and no .cursorrules file', () => {
    const root = makeTempDir()
    const drafts = importCursorDirectory(root)
    expect(drafts).toEqual([])
  })
})

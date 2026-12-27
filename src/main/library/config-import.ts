import { readFileSync, readdirSync, statSync } from 'fs'
import { basename, extname, join } from 'path'
import type { LibraryItemKind } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Config import (M2-04) — parses a `.claude/` directory's skills/agents, and
// a Cursor rules directory (`.cursor/rules/*` + a bare `.cursorrules`), into
// *draft* library items for developer review.
//
// Pure parsing/file-reading only. Nothing here touches a database or calls
// `library:create-item` — the IPC layer in `handlers.ts` returns these drafts
// to the renderer, and only an explicit, separate developer action (checking
// items in the review UI and confirming) calls `library:commit-import`,
// which is what actually lands checked items through the M2-03 IPC.
//
// Each file is parsed independently inside its own try/catch: one malformed
// or unreadable file in a directory of ten must not abort the other nine —
// it's recorded as a skipped draft with a reason instead (AC #2).
// ---------------------------------------------------------------------------

export interface ConfigImportDraft {
  kind: LibraryItemKind
  name: string
  content: string
  sourcePath: string
  skipped: boolean
  skipReason?: string
}

/**
 * Pulls a `name:` value out of a leading YAML frontmatter block
 * (`---\nname: foo\n...\n---`), matching this repo's own skill/agent file
 * convention. Falls back to `fallbackName` when there's no frontmatter, or
 * no `name` field in it. Returns the body with the frontmatter block
 * stripped off (or the raw text unchanged if there was none).
 */
function parseFrontmatterNamed(raw: string, fallbackName: string): { name: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw)
  if (!match) {
    return { name: fallbackName, body: raw }
  }

  const frontmatter = match[1]
  const body = raw.slice(match[0].length)
  const nameMatch = /^name:\s*(.+)$/m.exec(frontmatter)
  const name = nameMatch ? nameMatch[1].trim() : fallbackName

  return { name, body }
}

function skippedDraft(kind: LibraryItemKind, fallbackName: string, sourcePath: string, reason: string): ConfigImportDraft {
  return { kind, name: fallbackName, content: '', sourcePath, skipped: true, skipReason: reason }
}

/** Reads and parses one skill/agent-shaped file, or returns a skipped draft explaining why not. */
function importNamedMarkdownFile(kind: LibraryItemKind, filePath: string, fallbackName: string): ConfigImportDraft {
  let raw: string
  try {
    raw = readFileSync(filePath, 'utf-8')
  } catch (err) {
    return skippedDraft(kind, fallbackName, filePath, `Failed to read file: ${err instanceof Error ? err.message : String(err)}`)
  }

  const { name, body } = parseFrontmatterNamed(raw, fallbackName)
  const content = body.trim()
  if (content.length === 0) {
    return skippedDraft(kind, fallbackName, filePath, 'File is empty after stripping frontmatter')
  }

  return { kind, name, content, sourcePath: filePath, skipped: false }
}

/**
 * Parses a `.claude/` directory's skills (`skills/*\/SKILL.md`, one draft
 * `skill` item each) and agent definitions (`agents/*.md`, if that directory
 * exists — see note below) into draft library items.
 *
 * Agent shape note: this repo has no `.claude/agents/` directory to observe,
 * so the `*.md` + optional YAML-frontmatter `name:` shape is *inferred* from
 * the skills convention, not copied from a real example. Agents are imported
 * as `persona` items rather than `skill` items: a skill file is an
 * instruction set invoked for a specific task, while an agent definition
 * describes a standing role/personality a whole session adopts — `persona`
 * is the closer fit of the five kinds `library-service.ts` defines.
 */
export function importClaudeDirectory(claudeDirPath: string): ConfigImportDraft[] {
  const drafts: ConfigImportDraft[] = []

  const skillsDir = join(claudeDirPath, 'skills')
  for (const dirName of listSubdirectories(skillsDir)) {
    const skillPath = join(skillsDir, dirName, 'SKILL.md')
    drafts.push(importNamedMarkdownFile('skill', skillPath, dirName))
  }

  const agentsDir = join(claudeDirPath, 'agents')
  for (const fileName of listFiles(agentsDir, '.md')) {
    const agentPath = join(agentsDir, fileName)
    const fallbackName = basename(fileName, extname(fileName))
    drafts.push(importNamedMarkdownFile('persona', agentPath, fallbackName))
  }

  return drafts
}

/**
 * Parses a Cursor rules source into draft `rule` items: every file under
 * `<root>/.cursor/rules/`, plus a legacy bare `<root>/.cursorrules` file if
 * present. `root` is the directory that *contains* `.cursor/` (typically a
 * project root), not `.cursor/rules` itself.
 */
export function importCursorDirectory(root: string): ConfigImportDraft[] {
  const drafts: ConfigImportDraft[] = []

  const rulesDir = join(root, '.cursor', 'rules')
  for (const fileName of listFiles(rulesDir)) {
    const filePath = join(rulesDir, fileName)
    const fallbackName = basename(fileName, extname(fileName))
    drafts.push(importRuleFile(filePath, fallbackName))
  }

  const legacyPath = join(root, '.cursorrules')
  if (isFile(legacyPath)) {
    drafts.push(importRuleFile(legacyPath, '.cursorrules'))
  }

  return drafts
}

/** Cursor rule files have no frontmatter convention — the whole file is the rule content. */
function importRuleFile(filePath: string, fallbackName: string): ConfigImportDraft {
  let raw: string
  try {
    raw = readFileSync(filePath, 'utf-8')
  } catch (err) {
    return skippedDraft('rule', fallbackName, filePath, `Failed to read file: ${err instanceof Error ? err.message : String(err)}`)
  }

  if (raw.trim().length === 0) {
    return skippedDraft('rule', fallbackName, filePath, 'File is empty')
  }

  return { kind: 'rule', name: fallbackName, content: raw, sourcePath: filePath, skipped: false }
}

// ---------------------------------------------------------------------------
// Directory-listing helpers — return [] rather than throwing when the
// directory doesn't exist at all (no `.claude/skills`, no `.cursor/rules`,
// etc. is a normal "nothing to import from here", not an error).
// ---------------------------------------------------------------------------

function listSubdirectories(dirPath: string): string[] {
  try {
    return readdirSync(dirPath, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
  } catch {
    return []
  }
}

function listFiles(dirPath: string, extFilter?: string): string[] {
  try {
    return readdirSync(dirPath, { withFileTypes: true })
      .filter(entry => entry.isFile() && (!extFilter || entry.name.toLowerCase().endsWith(extFilter)))
      .map(entry => entry.name)
  } catch {
    return []
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

import type Database from 'better-sqlite3'
import { detectLanguages, type DetectedLanguage } from './language-detector'

export interface ToolingChoice {
  language: DetectedLanguage
  command: string
}

export interface ToolingConfig {
  tools: ToolingChoice[]
}

// ---------------------------------------------------------------------------
// Default language -> static-analysis-tool mapping.
//
// A plain data table by design — adding a new language/tool pair is a one-line
// addition here, never a restructuring of the resolution logic below.
// ---------------------------------------------------------------------------

// Each command requests machine-readable output where the tool supports it,
// so static-analysis.ts's parsers have a stable format to normalize from.
// Without --no-install, npx would download ESLint after every run of a project
// that doesn't use it, only to say that it has no settings.
const DEFAULT_TOOL_BY_LANGUAGE: Record<DetectedLanguage, string> = {
  javascript: 'npx --no-install eslint . --format json',
  typescript: 'npx --no-install eslint . --format json',
  python: 'ruff check . --output-format json',
  go: 'go vet ./...'
}

/**
 * Resolves a default static-analysis command per detected language. JS and TS
 * both resolve to the same ESLint invocation and are de-duplicated to a single
 * entry, since a project with both doesn't need two separate lint runs.
 */
export function resolveTooling(languages: DetectedLanguage[]): ToolingConfig {
  const seenCommands = new Set<string>()
  const tools: ToolingChoice[] = []

  for (const language of languages) {
    const command = DEFAULT_TOOL_BY_LANGUAGE[language]
    if (command == null || seenCommands.has(command)) continue
    seenCommands.add(command)
    tools.push({ language, command })
  }

  return { tools }
}

// ---------------------------------------------------------------------------
// Persistence — reuses the existing per-project `settings` key/value table
// (same table SETTINGS_SET_THEME/GET_THEME already use) rather than a new one.
// ---------------------------------------------------------------------------

const SETTINGS_KEY = 'tech_debt_tooling'

export function saveToolingConfig(db: Database.Database, config: ToolingConfig): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(SETTINGS_KEY, JSON.stringify(config))
}

export function loadToolingConfig(db: Database.Database): ToolingConfig | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(SETTINGS_KEY) as
    | { value: string }
    | undefined
  if (row == null) return null
  try {
    return JSON.parse(row.value) as ToolingConfig
  } catch {
    return null
  }
}

/** The project's saved tools, or the ones for the languages in it. A project without code yet is looked at again. */
export function projectTools(db: Database.Database, projectPath: string): ToolingConfig {
  const saved = loadToolingConfig(db)
  if (saved != null && saved.tools.length > 0) return saved
  const detected = resolveTooling(detectLanguages(projectPath))
  if (detected.tools.length > 0) saveToolingConfig(db, detected)
  return detected
}

import { readdirSync, existsSync, statSync } from 'fs'
import { join } from 'path'

export type DetectedLanguage = 'javascript' | 'typescript' | 'python' | 'go'

// ---------------------------------------------------------------------------
// Language detection for a TARGET project (the project a pipeline automates —
// never Shopfloor's own codebase, which is 100% TypeScript and irrelevant here).
// ---------------------------------------------------------------------------

const MANIFEST_SIGNALS: Array<{ file: string; language: DetectedLanguage }> = [
  { file: 'package.json', language: 'javascript' },
  { file: 'tsconfig.json', language: 'typescript' },
  { file: 'pyproject.toml', language: 'python' },
  { file: 'requirements.txt', language: 'python' },
  { file: 'go.mod', language: 'go' }
]

const EXTENSION_SIGNALS: Record<string, DetectedLanguage> = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.py': 'python',
  '.go': 'go'
}

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'build', '.venv', 'venv', '__pycache__'])

/**
 * Detects which languages are present in a target project by manifest-file
 * presence (fast, authoritative signal) and a shallow file-extension census
 * as a fallback for projects without a recognized manifest. Never recurses
 * into dependency/build directories.
 */
export function detectLanguages(projectPath: string): DetectedLanguage[] {
  const found = new Set<DetectedLanguage>()

  for (const signal of MANIFEST_SIGNALS) {
    if (existsSync(join(projectPath, signal.file))) {
      found.add(signal.language)
    }
  }

  if (found.size === 0) {
    censusExtensions(projectPath, found, 0)
  }

  return Array.from(found)
}

function censusExtensions(dir: string, found: Set<DetectedLanguage>, depth: number): void {
  if (depth > 3) return
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry)) continue
    const fullPath = join(dir, entry)
    let stat: import('fs').Stats
    try {
      stat = statSync(fullPath)
    } catch {
      continue
    }
    if (stat.isDirectory()) {
      censusExtensions(fullPath, found, depth + 1)
      continue
    }
    const dotIndex = entry.lastIndexOf('.')
    if (dotIndex === -1) continue
    const ext = entry.slice(dotIndex)
    const language = EXTENSION_SIGNALS[ext]
    if (language) found.add(language)
  }
}

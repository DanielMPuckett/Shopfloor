import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type { ProjectFacts } from '../../shared/starter-pipelines'
import { parseDocument } from 'yaml'
import { hasRemote } from './project-git'

/** The command that runs a project's tests, judged by the files in it, or null when there is no sign of one. */
export function findTestCommand(projectPath: string): string | null {
  const has = (file: string): boolean => existsSync(join(projectPath, file))
  if (has('package.json')) {
    try {
      const { scripts } = JSON.parse(readFileSync(join(projectPath, 'package.json'), 'utf8')) as {
        scripts?: Record<string, string>
      }
      // `npm init` writes a test script that only fails.
      if (scripts?.test != null && !scripts.test.includes('no test specified')) {
        return has('pnpm-lock.yaml') ? 'pnpm test' : has('yarn.lock') ? 'yarn test' : 'npm test'
      }
    } catch {
      // Not readable as JSON, so it says nothing about tests.
    }
  }
  if (has('Cargo.toml')) return 'cargo test'
  if (has('go.mod')) return 'go test ./...'
  if (has('pytest.ini') || has('pyproject.toml')) return 'pytest'
  return null
}

function hasPipelines(projectPath: string): boolean {
  let text: string
  try {
    text = readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8')
  } catch {
    return false
  }
  const doc = parseDocument(text)
  // A file that can't be read may hold someone's work, so it counts, too.
  if (doc.errors.length > 0) return true
  const pipelines = (doc.toJS() as { pipelines?: Record<string, { steps?: unknown[]; nodes?: unknown[] } | null> } | null)?.pipelines
  return Object.values(pipelines ?? {}).some((p) => (p?.nodes ?? p?.steps ?? []).length > 0)
}

export async function readProjectFacts(projectPath: string): Promise<ProjectFacts> {
  return {
    hasPipelines: hasPipelines(projectPath),
    testCommand: findTestCommand(projectPath),
    hasRemote: await hasRemote(projectPath)
  }
}

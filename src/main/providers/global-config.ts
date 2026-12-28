import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { parse, stringify } from 'yaml'
import type { ClaudeSignIn } from '../../shared/ipc-types'

// Settings that aren't secret and belong to the person rather than to a project.

export interface ProvidersConfig {
  ollama?: { base_url?: string }
  anthropic?: { sign_in?: ClaudeSignIn }
}

const configPath = (): string => join(homedir(), '.shopfloor', 'config.yaml')

function readAll(): Record<string, unknown> & { providers?: ProvidersConfig } {
  let content: string
  try {
    content = readFileSync(configPath(), 'utf8')
  } catch {
    return {} // Nothing was saved yet.
  }
  return (parse(content) as Record<string, unknown> | null) ?? {}
}

export function readProvidersConfig(): ProvidersConfig {
  try {
    return readAll().providers ?? {}
  } catch {
    return {} // The person made a mistake in the file by hand.
  }
}

/** Keeps everything else in the file, and fails rather than replace a file it can't read. */
export function saveProvidersConfig(changed: ProvidersConfig): void {
  const all = readAll()
  mkdirSync(dirname(configPath()), { recursive: true })
  writeFileSync(configPath(), stringify({ ...all, providers: { ...all.providers, ...changed } }), 'utf8')
}

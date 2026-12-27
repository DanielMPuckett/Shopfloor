import { readdirSync, readFileSync, statSync, type Dirent } from 'fs'
import { join } from 'path'
import { homedir } from 'os'

// M5-05: Codex is a PTY-wrapped CLI with no structured usage output on its
// own stdout/stderr — the codex CLI writes its own session JSONL logs under
// `~/.codex/sessions/<year>/<month>/<day>/rollout-*.jsonl` (overridable via
// `CODEX_HOME`, same convention the installed CLI's own config/session
// directories already use — confirmed by inspecting a real installed
// `~/.codex` directory on this machine, see the M5-05 implementation
// summary). Each session log line is a JSON object; the ones we care about
// look like:
//   { "type": "event_msg", "payload": { "type": "token_count",
//     "info": { "total_token_usage": { "input_tokens": ..., "output_tokens":
//     ..., "cached_input_tokens": ..., "total_tokens": ... }, ... } } }
// `total_token_usage` is already cumulative for the whole session, so the
// *last* token_count event in the file carries the run's final totals.

export interface CodexUsage {
  inputTokens?: number
  outputTokens?: number
  cachedInputTokens?: number
  totalTokens?: number
}

interface CodexTokenUsage {
  input_tokens?: number
  output_tokens?: number
  cached_input_tokens?: number
  total_tokens?: number
}

interface CodexSessionMetaPayload {
  type: 'session_meta'
  cwd?: string
}

interface CodexTokenCountPayload {
  type: 'token_count'
  info?: { total_token_usage?: CodexTokenUsage }
}

interface CodexSessionLine {
  type?: string
  payload?: CodexSessionMetaPayload | CodexTokenCountPayload | { type?: string }
}

function sessionsRoot(): string {
  const codexHome = process.env['CODEX_HOME']
  const base = codexHome != null && codexHome.trim() !== '' ? codexHome : join(homedir(), '.codex')
  return join(base, 'sessions')
}

// Codex nests rollout files under sessions/<year>/<month>/<day>/ — walk the
// whole tree rather than assuming a fixed depth, since that layout isn't
// part of any documented contract.
function listJsonlFiles(dir: string): string[] {
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true }) as Dirent[]
  } catch {
    return []
  }
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...listJsonlFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push(fullPath)
    }
  }
  return files
}

function readSessionMetaCwd(filePath: string): string | undefined {
  try {
    const firstLines = readFileSync(filePath, 'utf-8').split('\n').slice(0, 3)
    for (const line of firstLines) {
      const trimmed = line.trim()
      if (trimmed === '') continue
      const parsed = JSON.parse(trimmed) as CodexSessionLine
      if (parsed.payload != null && (parsed.payload as CodexSessionMetaPayload).type === 'session_meta') {
        return (parsed.payload as CodexSessionMetaPayload).cwd
      }
    }
  } catch {
    // Unreadable/malformed file — treat as no cwd match, never throw.
  }
  return undefined
}

// Picks the newest session log (by mtime) at/after `sinceMs`, preferring one
// whose recorded cwd matches `cwd` when any candidate's does. Falls back to
// the newest candidate overall if none match — a concurrent/unrelated codex
// session elsewhere on the machine is unlikely but possible, so cwd is a
// preference, not a hard filter, to avoid silently reporting nothing when
// the cwd format differs (e.g. slash direction) from what codex recorded.
function findNewestSessionFile(cwd: string, sinceMs: number): string | undefined {
  const files = listJsonlFiles(sessionsRoot())
  const candidates = files
    .map((filePath) => {
      let mtimeMs: number
      try {
        mtimeMs = statSync(filePath).mtimeMs
      } catch {
        return undefined
      }
      return { filePath, mtimeMs }
    })
    .filter((f): f is { filePath: string; mtimeMs: number } => f != null && f.mtimeMs >= sinceMs)

  if (candidates.length === 0) return undefined

  const normalizedCwd = cwd.replace(/\\/g, '/').toLowerCase()
  const matching = candidates.filter((c) => {
    const recordedCwd = readSessionMetaCwd(c.filePath)
    return recordedCwd != null && recordedCwd.replace(/\\/g, '/').toLowerCase() === normalizedCwd
  })

  const pool = matching.length > 0 ? matching : candidates
  return pool.reduce((newest, c) => (c.mtimeMs > newest.mtimeMs ? c : newest)).filePath
}

function parseLastTokenCount(filePath: string): CodexTokenUsage | undefined {
  let contents: string
  try {
    contents = readFileSync(filePath, 'utf-8')
  } catch {
    return undefined
  }

  let last: CodexTokenUsage | undefined
  for (const line of contents.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    let parsed: CodexSessionLine
    try {
      parsed = JSON.parse(trimmed) as CodexSessionLine
    } catch {
      continue
    }
    const payload = parsed.payload
    if (payload != null && (payload as CodexTokenCountPayload).type === 'token_count') {
      const usage = (payload as CodexTokenCountPayload).info?.total_token_usage
      if (usage != null) last = usage
    }
  }
  return last
}

/**
 * Reads the newest Codex CLI session log for `cwd` modified at/after
 * `sinceMs` and extracts the last `token_count` event's cumulative totals.
 * Never throws — any failure to locate/parse a log is reported as an
 * explicit "unavailable" state (all fields undefined), never a guessed or
 * scraped number.
 */
export function readLatestCodexUsage(cwd: string, sinceMs: number): CodexUsage {
  try {
    const filePath = findNewestSessionFile(cwd, sinceMs)
    if (filePath == null) return {}

    const usage = parseLastTokenCount(filePath)
    if (usage == null) return {}

    return {
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cachedInputTokens: usage.cached_input_tokens,
      totalTokens: usage.total_tokens
    }
  } catch {
    return {}
  }
}

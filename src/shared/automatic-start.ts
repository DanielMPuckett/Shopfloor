import type { EntryPoint } from './pipeline-types'
import { describeSchedule, scheduleProblem } from './schedule'

// What the screen and the main process both need to know about an entry point
// that starts its pipeline without a person.

export const START_EVENTS = ['commit', 'file', 'run'] as const
export type StartEvent = (typeof START_EVENTS)[number]

export function isAutomatic(entry: EntryPoint): boolean {
  return entry.kind === 'schedule' || entry.kind === 'event'
}

/** Why nothing can start this entry point, or null when something can. */
export function startProblem(entry: EntryPoint): string | null {
  if (entry.kind === 'schedule') return scheduleProblem(entry.schedule, entry.timeZone)
  if (entry.kind !== 'event') return null
  if (entry.event == null) return 'Choose what starts it.'
  return START_EVENTS.includes(entry.event) ? null : `Shopfloor doesn't know the event "${entry.event}".`
}

/** "every weekday at 09:00" or "a new commit", for use inside a sentence. */
export function describeStart(entry: EntryPoint): string {
  if (entry.kind === 'schedule') return describeSchedule(entry.schedule ?? '')
  switch (entry.event) {
    case 'commit':
      return 'a new commit'
    case 'file':
      return entry.files == null ? 'a changed file' : `a change to ${entry.files}`
    case 'run': {
      const what = entry.result === 'success' ? 'a successful' : entry.result === 'failed' ? 'a failed' : 'a finished'
      return entry.pipeline == null ? `${what} run of another pipeline` : `${what} run of ${entry.pipeline}`
    }
    default:
      return 'an event'
  }
}

/**
 * Whether a path, with forward slashes, fits patterns such as
 * "src/**\/*.ts, docs". A pattern without a slash fits at any depth, and a
 * folder's name stands for everything in it, as in .gitignore.
 */
export function fileMatcher(patterns: string | undefined): (path: string) => boolean {
  const expressions = (patterns ?? '')
    // Commas inside {a,b} belong to the pattern.
    .split(/,(?![^{]*\})/)
    .map((pattern) => pattern.trim().replace(/^\.?\//, '').replace(/\/$/, ''))
    .filter((pattern) => pattern !== '')
    .map((pattern) => new RegExp(`^${pattern.includes('/') ? '' : '(?:.*/)?'}${globSource(pattern)}(?:/.*)?$`))
  if (expressions.length === 0) return () => true
  return (path) => expressions.some((expression) => expression.test(path))
}

function globSource(pattern: string): string {
  let inBraces = false
  return pattern.replace(/\*\*\/|\*\*|\*|\?|[{},]|[.+^$()|[\]\\]/g, (token) => {
    switch (token) {
      case '**/':
        return '(?:.*/)?'
      case '**':
        return '.*'
      case '*':
        return '[^/]*'
      case '?':
        return '[^/]'
      case '{':
        inBraces = true
        return '(?:'
      case '}':
        // One without its partner is a plain letter.
        if (!inBraces) return '\\}'
        inBraces = false
        return ')'
      case ',':
        return inBraces ? '|' : ','
      default:
        return `\\${token}`
    }
  }) + (inBraces ? ')' : '')
}

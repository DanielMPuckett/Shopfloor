import { CronExpressionParser } from 'cron-parser'

// When a scheduled entry point starts its pipeline. The file holds a cron
// expression and a time zone; the screen shows the common ones as plain choices.

export function computerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/** Why this schedule can't be used, or null when it can. */
export function scheduleProblem(cron: string | undefined, timeZone?: string): string | null {
  if (cron == null || cron.trim() === '') return 'This start has no schedule.'
  // The library also takes six fields, for seconds, and names such as @daily.
  if (cron.trim().split(/\s+/).length !== 5) {
    return `"${cron}" is not a schedule. It needs five parts: minute, hour, day of the month, month and weekday.`
  }
  if (timeZone != null) {
    try {
      new Intl.DateTimeFormat('en', { timeZone })
    } catch {
      return `"${timeZone}" is not a time zone.`
    }
  }
  try {
    CronExpressionParser.parse(cron, { tz: timeZone ?? computerTimeZone() }).next()
    return null
  } catch (err) {
    return `"${cron}" is not a schedule: ${err instanceof Error ? err.message : String(err)}.`
  }
}

/**
 * The first start after `after`. A time that the clocks skip in spring starts
 * an hour later that day; one that happens twice in autumn starts once.
 */
export function nextStart(cron: string, timeZone: string | undefined, after: number): number | null {
  if (scheduleProblem(cron, timeZone) != null) return null
  return CronExpressionParser.parse(cron, { currentDate: new Date(after), tz: timeZone ?? computerTimeZone() }).next().getTime()
}

/** Every start after `after`, up to and including `until`: at most `limit`, keeping the latest. */
export function startsBetween(cron: string, timeZone: string | undefined, after: number, until: number, limit = 100): number[] {
  if (scheduleProblem(cron, timeZone) != null) return []
  const tz = timeZone ?? computerTimeZone()
  const starts: number[] = []
  const forward = CronExpressionParser.parse(cron, { currentDate: new Date(after), tz })
  while (starts.length <= limit) {
    const start = forward.next().getTime()
    if (start > until) return starts
    starts.push(start)
  }
  // Too many, so the latest are found from the other end. Counting back passes
  // over a start whose time the clocks skipped, which doesn't matter here.
  const back = CronExpressionParser.parse(cron, { currentDate: new Date(until + 1), tz })
  return Array.from({ length: limit }, () => back.prev().getTime()).reverse()
}

export const REPEATS = ['hour', 'day', 'weekday', 'week', 'custom'] as const
export type Repeat = (typeof REPEATS)[number]

export interface SimpleSchedule {
  every: Exclude<Repeat, 'custom'>
  /** "09:30". For an hourly schedule only the minutes count. */
  time: string
  /** 0 is Sunday. Only for a weekly schedule. */
  weekday: number
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export function toCron({ every, time, weekday }: SimpleSchedule): string {
  const [hour, minute] = time.split(':').map(Number)
  if (every === 'hour') return `${minute} * * * *`
  return `${minute} ${hour} * * ${every === 'day' ? '*' : every === 'weekday' ? '1-5' : weekday}`
}

/** The plain choice that a cron expression stands for, or null when there is none. */
export function fromCron(cron: string): SimpleSchedule | null {
  const match = /^(\d{1,2}) (\d{1,2}|\*) \* \* (\*|1-5|[0-7])$/.exec(cron.trim())
  if (match == null || scheduleProblem(cron) != null) return null
  const [, minute, hour, days] = match
  if (hour === '*' && days !== '*') return null
  return {
    every: hour === '*' ? 'hour' : days === '*' ? 'day' : days === '1-5' ? 'weekday' : 'week',
    time: `${(hour === '*' ? '0' : hour).padStart(2, '0')}:${minute.padStart(2, '0')}`,
    weekday: /^[0-7]$/.test(days) ? Number(days) % 7 : 1
  }
}

/** "every weekday at 09:00", for use inside a sentence. */
export function describeSchedule(cron: string): string {
  const simple = fromCron(cron)
  if (simple == null) return cron
  if (simple.every === 'hour') return `every hour at :${simple.time.slice(3)}`
  const day = simple.every === 'week' ? WEEKDAYS[simple.weekday] : simple.every
  return `every ${day} at ${simple.time}`
}

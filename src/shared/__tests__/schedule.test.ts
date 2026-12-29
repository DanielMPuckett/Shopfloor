import { describe, expect, it } from 'vitest'
import { defined } from '../testing/defined'
import { describeSchedule, fromCron, nextStart, scheduleProblem, startsBetween, toCron } from '../schedule'

const at = (iso: string): number => Date.parse(iso)
/** The next `count` starts, as UTC. */
function starts(cron: string, timeZone: string, from: string, count: number): string[] {
  const found: string[] = []
  let after = at(from)
  while (found.length < count) {
    after = nextStart(cron, timeZone, after) ?? NaN
    found.push(new Date(after).toISOString().slice(0, 16))
  }
  return found
}

describe('nextStart', () => {
  it('uses the time zone of the schedule, not of the computer', () => {
    expect(starts('0 9 * * *', 'America/Chicago', '2026-01-10T00:00Z', 1)).toEqual(['2026-01-10T15:00'])
    expect(starts('0 9 * * *', 'Asia/Tokyo', '2026-01-10T00:30Z', 1)).toEqual(['2026-01-11T00:00'])
    // Already Monday there, still Sunday in UTC.
    expect(starts('0 9 * * 1', 'Pacific/Auckland', '2026-01-10T00:00Z', 1)).toEqual(['2026-01-11T20:00'])
  })

  it('keeps the time on the clock when the clocks change', () => {
    expect(starts('0 9 * * *', 'Europe/Paris', '2026-03-27T12:00Z', 3)).toEqual([
      '2026-03-28T08:00',
      '2026-03-29T07:00',
      '2026-03-30T07:00'
    ])
    expect(starts('0 9 * * *', 'America/New_York', '2026-10-30T20:00Z', 3)).toEqual([
      '2026-10-31T13:00',
      '2026-11-01T14:00',
      '2026-11-02T14:00'
    ])
  })

  it('still starts once on the day that skips its time', () => {
    // 02:30 does not exist in New York on 8 March: it becomes 03:30.
    expect(starts('30 2 * * *', 'America/New_York', '2026-03-07T00:00Z', 3)).toEqual([
      '2026-03-07T07:30',
      '2026-03-08T07:30',
      '2026-03-09T06:30'
    ])
  })

  it('starts once on the day that has its time twice', () => {
    expect(starts('30 1 * * *', 'America/New_York', '2026-10-31T00:00Z', 3)).toEqual([
      '2026-10-31T05:30',
      '2026-11-01T05:30',
      '2026-11-02T06:30'
    ])
  })
})

describe('startsBetween', () => {
  it('lists the starts after one moment up to another, both edges included once', () => {
    const nine = at('2026-01-10T09:00Z')
    expect(startsBetween('0 9 * * *', 'UTC', nine - 1, nine)).toEqual([nine])
    expect(startsBetween('0 9 * * *', 'UTC', nine, nine + 60_000)).toEqual([])
    expect(startsBetween('0 9 * * *', 'UTC', nine, nine + 2 * 86_400_000)).toEqual([nine + 86_400_000, nine + 2 * 86_400_000])
  })

  it('counts a day with a clock change once', () => {
    expect(startsBetween('30 1 * * *', 'America/New_York', at('2026-11-01T00:00Z'), at('2026-11-02T00:00Z'))).toHaveLength(1)
    expect(startsBetween('30 2 * * *', 'America/New_York', at('2026-03-08T00:00Z'), at('2026-03-09T00:00Z'))).toHaveLength(1)
  })

  it('keeps the latest when there are too many', () => {
    const until = at('2026-01-10T09:00Z')
    const found = startsBetween('* * * * *', 'UTC', at('2025-01-01T00:00Z'), until, 5)
    expect(found).toHaveLength(5)
    expect(found.at(-1)).toBe(until)
  })
})

describe('scheduleProblem', () => {
  it.each(['', 'x', '0 9 * *', '0 0 9 * * *', '@daily', '0 25 * * *', '0 9 * * 8', '0 0 30 2 *'])('refuses "%s"', (cron) => {
    expect(scheduleProblem(cron)).not.toBeNull()
  })
  it('refuses an unknown time zone', () => {
    expect(scheduleProblem('0 9 * * *', 'Mars/Base')).toContain('Mars/Base')
    expect(scheduleProblem('0 9 * * *', 'Europe/Paris')).toBeNull()
  })
})

describe('plain choices', () => {
  it.each([
    ['15 * * * *', 'every hour at :15'],
    ['0 9 * * *', 'every day at 09:00'],
    ['30 17 * * 1-5', 'every weekday at 17:30'],
    ['5 8 * * 4', 'every Thursday at 08:05']
  ])('%s and back', (cron, text) => {
    const simple = fromCron(cron)
    expect(simple).not.toBeNull()
    expect(toCron(defined(simple))).toBe(cron)
    expect(describeSchedule(cron)).toBe(text)
  })
  it('leaves everything else as it is', () => {
    expect(fromCron('*/5 * * * *')).toBeNull()
    expect(fromCron('0 9 1 * *')).toBeNull()
    expect(fromCron('0 * * * 1-5')).toBeNull()
    expect(describeSchedule('*/5 * * * *')).toBe('*/5 * * * *')
  })
})

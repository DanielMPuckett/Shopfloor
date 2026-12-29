import * as React from 'react'
import type { EntryPoint } from '@shared/pipeline-types'
import { computerTimeZone, fromCron, scheduleProblem, toCron, WEEKDAYS, type Repeat, type SimpleSchedule } from '@shared/schedule'
import { FieldRow } from '../FieldRow'
import { Input } from '../../ui/Input'

const REPEAT_LABELS: Record<Repeat, string> = {
  hour: 'Every hour',
  day: 'Every day',
  weekday: 'Every weekday',
  week: 'Every week',
  custom: 'Custom'
}

export const DEFAULT_SCHEDULE: SimpleSchedule = { every: 'weekday', time: '09:00', weekday: 1 }

export const selectClass = 'h-9 w-full rounded-md border border-border bg-bg-raised px-2 text-sm text-text'

const TIME_ZONES = Intl.supportedValuesOf('timeZone')

/** When a scheduled entry point starts its pipeline. */
export function ScheduleFields({ entry, onChange }: { entry: EntryPoint; onChange: (next: EntryPoint) => void }): React.JSX.Element {
  const cron = entry.schedule ?? ''
  const simple = fromCron(cron)
  // "Custom" stays chosen while what was typed happens to match a plain choice.
  const [custom, setCustom] = React.useState(simple == null)
  const [text, setText] = React.useState(cron)
  const [problem, setProblem] = React.useState<string | null>(null)
  React.useEffect(() => setText(cron), [cron])

  const timeZone = entry.timeZone ?? computerTimeZone()
  const zones = TIME_ZONES.includes(timeZone) ? TIME_ZONES : [timeZone, ...TIME_ZONES]

  function change(values: Partial<SimpleSchedule>): void {
    onChange({ ...entry, schedule: toCron({ ...(simple ?? DEFAULT_SCHEDULE), ...values }) })
  }

  function commitText(): void {
    const found = scheduleProblem(text)
    setProblem(found)
    if (found == null && text.trim() !== cron) onChange({ ...entry, schedule: text.trim() })
  }

  return (
    <>
      <FieldRow label="Repeat">
        <select
          value={custom || simple == null ? 'custom' : simple.every}
          onChange={(e) => {
            const every = e.target.value as Repeat
            setProblem(null)
            setCustom(every === 'custom')
            if (every !== 'custom') change({ every })
          }}
          className={selectClass}
        >
          {Object.entries(REPEAT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </FieldRow>
      {custom || simple == null ? (
        <FieldRow label="Minute, hour, day, month, weekday">
          <Input
            value={text}
            error={problem ?? undefined}
            onChange={(e) => setText(e.target.value)}
            onBlur={commitText}
            onKeyDown={(e) => { if (e.key === 'Enter') commitText() }}
            className="font-mono"
          />
        </FieldRow>
      ) : (
        <>
          {simple.every === 'week' && (
            <FieldRow label="Day">
              <select value={simple.weekday} onChange={(e) => change({ weekday: Number(e.target.value) })} className={selectClass}>
                {WEEKDAYS.map((day, i) => <option key={day} value={i}>{day}</option>)}
              </select>
            </FieldRow>
          )}
          {simple.every === 'hour' ? (
            <FieldRow label="Minutes past the hour">
              <select
                value={Number(simple.time.slice(3))}
                onChange={(e) => change({ time: `00:${e.target.value.padStart(2, '0')}` })}
                className={selectClass}
              >
                {Array.from({ length: 60 }, (_, minute) => <option key={minute} value={minute}>{minute}</option>)}
              </select>
            </FieldRow>
          ) : (
            <FieldRow label="Time">
              <Input
                type="time"
                value={simple.time}
                // Empty while the person is still typing.
                onChange={(e) => { if (e.target.value !== '') change({ time: e.target.value }) }}
              />
            </FieldRow>
          )}
        </>
      )}
      <FieldRow label="Time zone">
        <select value={timeZone} onChange={(e) => onChange({ ...entry, timeZone: e.target.value })} className={selectClass}>
          {zones.map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
        </select>
      </FieldRow>
    </>
  )
}

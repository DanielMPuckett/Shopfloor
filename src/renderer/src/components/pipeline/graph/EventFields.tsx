import * as React from 'react'
import type { EntryPoint } from '@shared/pipeline-types'
import type { StartEvent } from '@shared/automatic-start'
import { FieldRow } from '../FieldRow'
import { Input } from '../../ui/Input'
import { selectClass } from './ScheduleFields'

const EVENT_LABELS: Record<StartEvent, string> = {
  commit: 'A new commit',
  file: 'A changed file',
  run: 'A finished run'
}

/** What has to happen for an event entry point to start its pipeline. */
export function EventFields({
  entry,
  otherPipelines,
  onChange
}: {
  entry: EntryPoint
  otherPipelines: string[]
  onChange: (next: EntryPoint) => void
}): React.JSX.Element {
  // A pipeline that is gone stays visible, or nobody would see why nothing starts.
  const pipelines =
    entry.pipeline == null || otherPipelines.includes(entry.pipeline) ? otherPipelines : [...otherPipelines, entry.pipeline]

  return (
    <>
      <FieldRow label="Event">
        <select
          value={entry.event ?? ''}
          onChange={(e) =>
            onChange({ ...entry, event: e.target.value as StartEvent, files: undefined, pipeline: undefined, result: undefined })
          }
          className={selectClass}
        >
          {entry.event == null && <option value="" disabled>Choose…</option>}
          {Object.entries(EVENT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </FieldRow>
      {entry.event === 'file' && (
        <FieldRow label="Files">
          <Input
            defaultValue={entry.files ?? ''}
            placeholder="Any file, or for example src/**/*.ts, *.md"
            onBlur={(e) => {
              const files = e.target.value.trim()
              if (files !== (entry.files ?? '')) onChange({ ...entry, files: files === '' ? undefined : files })
            }}
          />
        </FieldRow>
      )}
      {entry.event === 'run' && (
        <>
          <FieldRow label="Of pipeline">
            <select
              value={entry.pipeline ?? ''}
              onChange={(e) => onChange({ ...entry, pipeline: e.target.value === '' ? undefined : e.target.value })}
              className={selectClass}
            >
              <option value="">Any other pipeline</option>
              {pipelines.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </FieldRow>
          <FieldRow label="When it">
            <select
              value={entry.result ?? ''}
              onChange={(e) => onChange({ ...entry, result: e.target.value === '' ? undefined : (e.target.value as EntryPoint['result']) })}
              className={selectClass}
            >
              <option value="">Succeeds or fails</option>
              <option value="success">Succeeds</option>
              <option value="failed">Fails</option>
            </select>
          </FieldRow>
        </>
      )}
    </>
  )
}

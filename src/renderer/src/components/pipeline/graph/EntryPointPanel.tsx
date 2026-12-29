import * as React from 'react'
import { User, GitBranch, Zap, Clock, X, Plus, type LucideIcon } from 'lucide-react'
import type { AutomaticStart } from '@shared/ipc-types'
import type { EntryPoint, EntryPointKind, GraphNode } from '@shared/pipeline-types'
import { describeStart, isAutomatic, startProblem } from '@shared/automatic-start'
import { computerTimeZone, nextStart, toCron } from '@shared/schedule'
import { Dialog, DialogContent } from '../../ui/Dialog'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { StateLabel } from '../../ui/StateLabel'
import { FieldRow } from '../FieldRow'
import { EventFields } from './EventFields'
import { DEFAULT_SCHEDULE, ScheduleFields, selectClass } from './ScheduleFields'

const ENTRY_KIND_META: Record<EntryPointKind, { label: string; Icon: LucideIcon }> = {
  manual: { label: 'Manual', Icon: User },
  pipeline: { label: 'Pipeline handoff', Icon: GitBranch },
  event: { label: 'Event', Icon: Zap },
  schedule: { label: 'Schedule', Icon: Clock }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function itemsToText(entry: EntryPoint): string {
  return (entry.defaultInputItems ?? []).map((i) => String(i.value)).join(', ')
}

function textToItems(text: string): EntryPoint['defaultInputItems'] {
  const values = text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return values.length > 0 ? values.map((value) => ({ type: 'any' as const, value })) : undefined
}

const DATE_FORMAT: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }

function formatStart(time: number): string {
  return new Date(time).toLocaleString(undefined, DATE_FORMAT)
}

function describeMissed({ missedAt, missedCount }: AutomaticStart): string {
  const last = formatStart(missedAt ?? 0)
  return missedCount === 1 ? `Missed the start of ${last}` : `Missed ${missedCount} starts, the last on ${last}`
}

/** A start that is turned on, and what it needs from the person. */
function StartStatus({ entry, start }: { entry: EntryPoint; start: AutomaticStart | undefined }): React.JSX.Element | null {
  if (!isAutomatic(entry)) return null
  const problem = startProblem(entry)
  if (problem != null) return <span className="text-error">{problem}</span>
  if (start == null) return <span className="text-text-muted">Paused</span>
  if (entry.kind === 'event') return <span>On</span>
  return <span>Next: {formatStart(nextStart(entry.schedule ?? '', entry.timeZone, Date.now()) ?? 0)}</span>
}

/** Leaves out what only another kind of start uses. */
function changeKind({ id, targetNodeId, targetPortId, defaultInputItems }: EntryPoint, kind: EntryPointKind): EntryPoint {
  return {
    id,
    kind,
    targetNodeId,
    ...(targetPortId != null ? { targetPortId } : {}),
    ...(defaultInputItems != null ? { defaultInputItems } : {}),
    ...(kind === 'schedule' ? { schedule: toCron(DEFAULT_SCHEDULE), timeZone: computerTimeZone() } : {}),
    ...(kind === 'event' ? { event: 'commit' as const } : {})
  }
}

function EntryPointRow({
  entry,
  nodes,
  otherPipelines,
  start,
  onChange,
  onSetOn,
  onAnswer,
  onRequestRemove
}: {
  entry: EntryPoint
  nodes: GraphNode[]
  otherPipelines: string[]
  start: AutomaticStart | undefined
  onChange: (next: EntryPoint) => void
  onSetOn: (on: boolean) => void
  onAnswer: (run: boolean) => void
  onRequestRemove: () => void
}): React.JSX.Element {
  const [editing, setEditing] = React.useState(false)
  const meta = ENTRY_KIND_META[entry.kind]
  const targetNode = nodes.find((n) => n.id === entry.targetNodeId)

  return (
    <li className="border-b border-border py-2 text-sm" data-testid={`entry-point-${entry.id}`}>
      <div className="flex flex-wrap items-center gap-2.5">
        <meta.Icon size={14} aria-hidden="true" />
        <span>{isAutomatic(entry) && startProblem(entry) == null ? capitalize(describeStart(entry)) : meta.label}</span>
        <span className="text-text-muted">→</span>
        <span className="min-w-0 flex-1 truncate">{targetNode?.name ?? '(unknown node)'}</span>
        <StartStatus entry={entry} start={start} />
        {isAutomatic(entry) && (
          <Button
            variant="outline"
            size="sm"
            disabled={start == null && startProblem(entry) != null}
            onClick={() => onSetOn(start == null)}
          >
            {start == null ? 'Turn on' : 'Pause'}
          </Button>
        )}
        <Button variant="ghost" size="sm" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
          {editing ? 'Done' : 'Edit'}
        </Button>
        <button
          type="button"
          onClick={onRequestRemove}
          aria-label={`Remove entry point: ${meta.label} -> ${targetNode?.name ?? entry.targetNodeId}`}
          className="rounded-md p-1 text-text-muted hover:text-text"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {start?.missedAt != null && (
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-6">
          <StateLabel state="needs-you">{describeMissed(start)}</StateLabel>
          <Button size="sm" onClick={() => onAnswer(true)}>Run now</Button>
          <Button variant="outline" size="sm" onClick={() => onAnswer(false)}>Skip</Button>
        </div>
      )}
      {start?.problem != null && (
        <div className="mt-2 flex flex-wrap items-center gap-2 pl-6">
          <span className="min-w-0 text-error" role="alert">{start.problem}</span>
          <Button variant="outline" size="sm" onClick={() => onAnswer(false)}>Dismiss</Button>
        </div>
      )}
      {editing && (
        <div className="mt-3 grid grid-cols-1 gap-x-4 pl-6 sm:grid-cols-2">
          <FieldRow label="Started by">
            <select
              value={entry.kind}
              onChange={(e) => {
                if (start != null) onSetOn(false)
                onChange(changeKind(entry, e.target.value as EntryPointKind))
              }}
              className={selectClass}
            >
              {Object.entries(ENTRY_KIND_META).map(([k, m]) => (
                <option key={k} value={k}>{m.label}</option>
              ))}
            </select>
          </FieldRow>
          <FieldRow label="First step">
            <select
              value={entry.targetNodeId}
              onChange={(e) => onChange({ ...entry, targetNodeId: e.target.value, targetPortId: undefined })}
              className={selectClass}
            >
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>{n.name}</option>
              ))}
            </select>
          </FieldRow>
          {entry.kind === 'schedule' && <ScheduleFields entry={entry} onChange={onChange} />}
          {entry.kind === 'event' && <EventFields entry={entry} otherPipelines={otherPipelines} onChange={onChange} />}
          {isAutomatic(entry) && (
              <FieldRow label="Task">
                <Input
                  defaultValue={entry.task ?? ''}
                  onBlur={(e) => {
                    const task = e.target.value.trim()
                    if (task !== (entry.task ?? '')) onChange({ ...entry, task: task === '' ? undefined : task })
                  }}
                />
              </FieldRow>
          )}
          <FieldRow label="Input items, separated by commas">
            <Input
              defaultValue={itemsToText(entry)}
              onBlur={(e) => {
                if (e.target.value !== itemsToText(entry)) onChange({ ...entry, defaultInputItems: textToItems(e.target.value) })
              }}
            />
          </FieldRow>
        </div>
      )}
    </li>
  )
}

export function EntryPointPanel({
  entryPoints,
  nodes,
  otherPipelines,
  starts,
  onChange,
  onSetOn,
  onAnswer
}: {
  entryPoints: EntryPoint[]
  nodes: GraphNode[]
  otherPipelines: string[]
  /** The starts that are turned on, by entry point. */
  starts: Map<string, AutomaticStart>
  onChange: (next: EntryPoint[]) => void
  onSetOn: (entryPointId: string, on: boolean) => void
  /** Runs or skips what was missed. */
  onAnswer: (entryPointId: string, run: boolean) => void
}): React.JSX.Element {
  const [removeId, setRemoveId] = React.useState<string | null>(null)
  const removeTarget = entryPoints.find((e) => e.id === removeId)

  function update(id: string, next: EntryPoint): void {
    onChange(entryPoints.map((e) => (e.id === id ? next : e)))
  }

  function add(): void {
    if (nodes.length === 0) return
    const next: EntryPoint = {
      id: crypto.randomUUID(),
      kind: 'manual',
      targetNodeId: nodes[0].id
    }
    onChange([...entryPoints, next])
  }

  function confirmRemove(): void {
    if (removeId == null) return
    if (starts.has(removeId)) onSetOn(removeId, false)
    onChange(entryPoints.filter((e) => e.id !== removeId))
    setRemoveId(null)
  }

  return (
    <div className="max-w-3xl p-4">
      <h2 className="mb-1 text-xs font-semibold text-text-muted">Entry points</h2>
      {entryPoints.length === 0 && <p className="py-2 text-sm text-text-muted">No entry points yet.</p>}
      <ul role="list">
        {entryPoints.map((e) => (
          <EntryPointRow
            key={e.id}
            entry={e}
            nodes={nodes}
            otherPipelines={otherPipelines}
            start={starts.get(e.id)}
            onChange={(next) => update(e.id, next)}
            onSetOn={(on) => onSetOn(e.id, on)}
            onAnswer={(run) => onAnswer(e.id, run)}
            onRequestRemove={() => setRemoveId(e.id)}
          />
        ))}
      </ul>
      <Button variant="ghost" size="sm" className="-ml-3 mt-2" leftIcon={<Plus size={13} />} disabled={nodes.length === 0} onClick={add}>
        Add entry point
      </Button>

      {/* Removing an entry point changes how the pipeline can be started, so —
          unlike the throwaway exploration's always-immediate "×" — it gets the
          same destructive-action confirmation the flat step editor already
          uses for deleting a step (see PipelineCanvas's delete-step dialog). */}
      <Dialog open={removeTarget != null} onOpenChange={(v) => { if (!v) setRemoveId(null) }}>
        <DialogContent
          size="sm"
          title="Remove Entry Point"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setRemoveId(null)}>Cancel</Button>
              <Button variant="destructive" size="sm" onClick={confirmRemove}>Remove</Button>
            </>
          }
        >
          <div className="text-sm text-text">
            Remove the {removeTarget != null ? ENTRY_KIND_META[removeTarget.kind].label : ''} entry point? The
            pipeline can no longer be started from it.
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

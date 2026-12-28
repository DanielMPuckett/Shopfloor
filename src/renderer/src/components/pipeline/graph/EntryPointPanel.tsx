import * as React from 'react'
import { User, GitBranch, Zap, Clock, X, Plus, type LucideIcon } from 'lucide-react'
import type { EntryPoint, EntryPointKind, GraphNode } from '@shared/pipeline-types'
import { Dialog, DialogContent } from '../../ui/Dialog'
import { Button } from '../../ui/Button'
import { T } from './tokens'

const ENTRY_KIND_META: Record<EntryPointKind, { label: string; Icon: LucideIcon }> = {
  manual: { label: 'Manual', Icon: User },
  pipeline: { label: 'Pipeline handoff', Icon: GitBranch },
  event: { label: 'Event', Icon: Zap },
  schedule: { label: 'Schedule', Icon: Clock }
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

function EntryPointRow({
  entry,
  nodes,
  onChange,
  onRequestRemove
}: {
  entry: EntryPoint
  nodes: GraphNode[]
  onChange: (next: EntryPoint) => void
  onRequestRemove: () => void
}): React.JSX.Element {
  const [editing, setEditing] = React.useState(false)
  const meta = ENTRY_KIND_META[entry.kind]
  const targetNode = nodes.find((n) => n.id === entry.targetNodeId)

  return (
    <div style={{ borderBottom: `1px solid ${T.line}`, padding: '10px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontFamily: T.font, color: T.ink, fontSize: 'var(--text-sm)' }}>
        <meta.Icon size={14} />
        <span style={{ width: 120 }}>{meta.label}</span>
        <span style={{ color: T.muted }}>→</span>
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {targetNode?.name ?? '(unknown node)'}
        </span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {(entry.defaultInputItems ?? []).map((item, i) => (
            <span
              key={i}
              style={{ fontSize: 'var(--text-2xs)', color: T.muted, border: `1px solid ${T.line}`, borderRadius: 'var(--radius-md)', padding: '1px 6px' }}
            >
              {String(item.value)}
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer', fontSize: 'var(--text-xs)' }}
        >
          Edit
        </button>
        <button
          type="button"
          onClick={onRequestRemove}
          aria-label={`Remove entry point: ${meta.label} -> ${targetNode?.name ?? entry.targetNodeId}`}
          style={{ background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer' }}
        >
          <X size={14} />
        </button>
      </div>
      {editing && (
        <div style={{ display: 'flex', gap: 10, marginTop: 8, paddingLeft: 24, fontFamily: T.font, fontSize: 'var(--text-xs)' }}>
          <select
            value={entry.kind}
            onChange={(e) => onChange({ ...entry, kind: e.target.value as EntryPointKind })}
            style={{ background: T.floor, color: T.ink, border: `1px solid ${T.line}`, padding: '4px 6px' }}
          >
            {Object.entries(ENTRY_KIND_META).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            value={entry.targetNodeId}
            onChange={(e) => onChange({ ...entry, targetNodeId: e.target.value, targetPortId: undefined })}
            style={{ background: T.floor, color: T.ink, border: `1px solid ${T.line}`, padding: '4px 6px' }}
          >
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </select>
          <input
            placeholder="Default input items, comma-separated"
            defaultValue={itemsToText(entry)}
            onBlur={(e) => onChange({ ...entry, defaultInputItems: textToItems(e.target.value) })}
            style={{ background: T.floor, color: T.ink, border: `1px solid ${T.line}`, padding: '4px 6px', flex: 1 }}
          />
        </div>
      )}
    </div>
  )
}

export function EntryPointPanel({
  entryPoints,
  nodes,
  onChange
}: {
  entryPoints: EntryPoint[]
  nodes: GraphNode[]
  onChange: (next: EntryPoint[]) => void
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
    onChange(entryPoints.filter((e) => e.id !== removeId))
    setRemoveId(null)
  }

  return (
    <div style={{ width: 420, fontFamily: T.font, padding: 16, overflowY: 'auto' }}>
      <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: T.muted, marginBottom: 10 }}>
        Entry points
      </div>
      {entryPoints.length === 0 && (
        <div style={{ color: T.muted, fontSize: 'var(--text-sm)', padding: '10px 0' }}>No entry points yet.</div>
      )}
      {entryPoints.map((e) => (
        <EntryPointRow
          key={e.id}
          entry={e}
          nodes={nodes}
          onChange={(next) => update(e.id, next)}
          onRequestRemove={() => setRemoveId(e.id)}
        />
      ))}
      <button
        type="button"
        onClick={add}
        disabled={nodes.length === 0}
        style={{
          marginTop: 10,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'transparent',
          border: `1px dashed ${T.muted}`,
          color: T.muted,
          padding: '6px 12px',
          cursor: nodes.length === 0 ? 'not-allowed' : 'pointer',
          opacity: nodes.length === 0 ? 0.5 : 1,
          fontFamily: T.font,
          fontSize: 'var(--text-xs)'
        }}
      >
        <Plus size={12} /> Add entry point
      </button>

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

import React, { useMemo } from 'react'
import { Code2, ListChecks, Eye, Lock, CheckCircle2, Circle, Plus } from 'lucide-react'
import type { LessonGraphNode, LessonGraphEdge, LessonCompletionKind, LessonJoinType } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M6-05 — the course-builder's lesson-unlock graph canvas. Implements
// LessonUnlockGraph.stories.tsx (UX round 2) exactly, against the real
// `lessons`/`lesson_unlock_edges` schema via `lesson-graph-service.ts` —
// NOT a reskin of GraphCanvas.tsx (no ports/data-flow edges; see that story
// file's own header comment on what's reused vs. dropped). This is the
// course-builder's primary canvas — CourseBuilder.tsx wraps it and owns the
// shell navigation, not this file.
// ---------------------------------------------------------------------------

const NODE_W = 172
const NODE_H = 92

const COMPLETION_META: Record<LessonCompletionKind, { Icon: typeof Code2; label: string }> = {
  'code-task': { Icon: Code2, label: 'Code task' },
  quiz: { Icon: ListChecks, label: 'Quiz' },
  view: { Icon: Eye, label: 'View only' }
}

function nodeAnchor(n: LessonGraphNode, side: 'left' | 'right'): { x: number; y: number } {
  const x = n.layoutX ?? 0
  const y = n.layoutY ?? 0
  return { x: x + (side === 'left' ? 0 : NODE_W), y: y + NODE_H / 2 }
}

function JoinBadge({ type, x, y }: { type: LessonJoinType; x: number; y: number }): React.JSX.Element {
  const isOr = type === 'or'
  return (
    <div
      className="absolute text-[10px] font-bold tracking-wide rounded-full px-2 py-0.5"
      style={{
        left: x - 34,
        top: y - 11,
        color: isOr ? 'var(--color-bg)' : 'var(--color-text)',
        backgroundColor: isOr ? 'var(--color-warning)' : 'var(--color-bg-subtle)',
        border: `1px solid ${isOr ? 'var(--color-warning)' : 'var(--color-border)'}`
      }}
    >
      {isOr ? 'ANY ONE' : 'ALL REQUIRED'}
    </div>
  )
}

interface LessonCardProps {
  node: LessonGraphNode
  selected: boolean
  onSelect: () => void
  onToggleJoinType: () => void
  hasJoinBadge: boolean
}

function LessonCard({ node, selected, onSelect }: LessonCardProps): React.JSX.Element {
  const meta = COMPLETION_META[node.completionKind]
  return (
    <button
      type="button"
      onClick={onSelect}
      className="absolute text-left rounded px-2.5 py-2"
      style={{
        left: node.layoutX ?? 0,
        top: node.layoutY ?? 0,
        width: NODE_W,
        minHeight: NODE_H,
        backgroundColor: 'var(--color-bg-subtle)',
        border: `${node.optional ? '1.5px dashed' : '1px solid'} ${selected ? 'var(--color-accent)' : 'var(--color-border)'}`,
        borderLeftWidth: 4,
        borderLeftStyle: 'solid',
        borderLeftColor: node.trackColor ?? 'var(--color-text-faint)'
      }}
    >
      <div className="flex items-start justify-between gap-1.5">
        <div className="text-[12.5px] font-semibold leading-snug" style={{ color: 'var(--color-text)' }}>
          {node.title}
        </div>
        {node.completionKind === 'view' ? (
          <Circle size={13} />
        ) : (
          <CheckCircle2 size={13} style={{ color: 'var(--color-success, #4fb3a9)' }} />
        )}
      </div>
      {node.optional && (
        <div className="text-[10px] mt-0.5" style={{ color: 'var(--color-text-faint)' }}>
          Optional — doesn&apos;t block later lessons
        </div>
      )}
      <div
        className="inline-flex items-center gap-1 mt-2 text-[10.5px] rounded px-1.5 py-0.5"
        style={{ color: 'var(--color-text-faint)', border: '1px solid var(--color-border)' }}
      >
        <meta.Icon size={11} /> {meta.label}
      </div>
    </button>
  )
}

export interface LessonUnlockGraphProps {
  nodes: LessonGraphNode[]
  edges: LessonGraphEdge[]
  selectedLessonId?: string
  onSelectLesson: (lessonId: string) => void
  onToggleJoinType: (lessonId: string) => void
  onAddLesson: () => void
}

export function LessonUnlockGraph({
  nodes,
  edges,
  selectedLessonId,
  onSelectLesson,
  onToggleJoinType,
  onAddLesson
}: LessonUnlockGraphProps): React.JSX.Element {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const incomingCount = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of edges) counts.set(e.toLessonId, (counts.get(e.toLessonId) ?? 0) + 1)
    return counts
  }, [edges])

  const width = nodes.length === 0 ? 800 : Math.max(...nodes.map((n) => (n.layoutX ?? 0) + NODE_W)) + 260
  const height = nodes.length === 0 ? 400 : Math.max(...nodes.map((n) => (n.layoutY ?? 0) + NODE_H)) + 40

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b" style={{ borderColor: 'var(--color-border)' }}>
        <div className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
          Unlock graph
        </div>
        <button
          type="button"
          onClick={onAddLesson}
          className="inline-flex items-center gap-1.5 text-xs rounded px-2.5 py-1"
          style={{ border: '1px dashed var(--color-text-faint)', color: 'var(--color-text-faint)' }}
        >
          <Plus size={12} /> Add lesson
        </button>
      </div>
      <div className="relative flex-1 overflow-auto" style={{ backgroundColor: 'var(--color-bg)' }}>
        {nodes.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-sm" style={{ color: 'var(--color-text-faint)' }}>
            <Lock size={20} />
            <div className="mt-2">No lessons yet. Add a lesson to start the unlock graph.</div>
          </div>
        ) : (
          <div className="relative" style={{ width, height }}>
            <svg width={width} height={height} className="absolute left-0 top-0 pointer-events-none">
              {edges.map((e, i) => {
                const from = byId.get(e.fromLessonId)
                const to = byId.get(e.toLessonId)
                if (from == null || to == null) return null
                const a = nodeAnchor(from, 'right')
                const b = nodeAnchor(to, 'left')
                const mx = (a.x + b.x) / 2
                const dashed = to.optional === true
                return (
                  <path
                    key={`${e.fromLessonId}-${e.toLessonId}-${i}`}
                    d={`M${a.x} ${a.y} C${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}`}
                    fill="none"
                    stroke="var(--color-text-faint)"
                    strokeWidth={1.75}
                    strokeDasharray={dashed ? '5 4' : undefined}
                  />
                )
              })}
            </svg>
            {nodes.map((n) => (
              <LessonCard
                key={n.id}
                node={n}
                selected={n.id === selectedLessonId}
                onSelect={() => onSelectLesson(n.id)}
                onToggleJoinType={() => onToggleJoinType(n.id)}
                hasJoinBadge={(incomingCount.get(n.id) ?? 0) > 1}
              />
            ))}
            {nodes
              .filter((n) => (incomingCount.get(n.id) ?? 0) > 1)
              .map((n) => {
                const anchor = nodeAnchor(n, 'left')
                return (
                  <div
                    key={`join-${n.id}`}
                    onClick={() => onToggleJoinType(n.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onToggleJoinType(n.id)
                    }}
                    role="button"
                    aria-label={`Toggle join type for ${n.title} (currently ${n.joinType === 'or' ? 'any one' : 'all required'})`}
                    tabIndex={0}
                    title="Click to toggle AND/OR join"
                    style={{ cursor: 'pointer' }}
                  >
                    <JoinBadge type={n.joinType} x={anchor.x} y={anchor.y} />
                  </div>
                )
              })}
          </div>
        )}
      </div>
    </div>
  )
}

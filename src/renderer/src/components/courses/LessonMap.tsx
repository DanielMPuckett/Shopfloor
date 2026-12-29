import * as React from 'react'
import { BookOpen, Code2, ListChecks } from 'lucide-react'
import type { LessonCompletionKind, LessonGraphEdge, LessonGraphNode } from '@shared/ipc-types'
import { columnsOf } from '@components/pipeline/graph/layout'
import { cn } from '@renderer/lib/utils'

const WIDTH = 176
const HEIGHT = 56
const COLUMN_GAP = 56
const ROW_GAP = 28
const MARGIN = 24

const KIND: Record<LessonCompletionKind, { Icon: typeof Code2; label: string }> = {
  view: { Icon: BookOpen, label: 'Reading' },
  quiz: { Icon: ListChecks, label: 'Quiz' },
  'code-task': { Icon: Code2, label: 'Code task' }
}

export interface LessonMapProps {
  nodes: LessonGraphNode[]
  edges: LessonGraphEdge[]
  selectedId: string | null
  onSelect: (id: string) => void
}

/** The lessons of a course from left to right, each connected to the ones it opens. */
export function LessonMap({ nodes, edges, selectedId, onSelect }: LessonMapProps): React.JSX.Element {
  const { places, width, height } = React.useMemo(() => {
    const columns = columnsOf(nodes.map((n) => n.id), edges.map((e) => [e.fromLessonId, e.toLessonId]))
    const used = new Map<number, number>()
    const found = new Map(
      nodes.map(({ id }) => {
        const column = columns.get(id) ?? 0
        const row = used.get(column) ?? 0
        used.set(column, row + 1)
        return [id, { x: MARGIN + column * (WIDTH + COLUMN_GAP), y: MARGIN + row * (HEIGHT + ROW_GAP) }]
      })
    )
    return {
      places: found,
      width: 2 * MARGIN + Math.max(0, ...used.keys()) * (WIDTH + COLUMN_GAP) + WIDTH,
      height: 2 * MARGIN + Math.max(1, ...used.values()) * (HEIGHT + ROW_GAP) - ROW_GAP
    }
  }, [nodes, edges])

  return (
    <div
      className="h-full overflow-auto bg-floor"
      style={{
        backgroundImage: 'radial-gradient(var(--color-border) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
        backgroundAttachment: 'local'
      }}
    >
      <div className="relative" style={{ width, height }}>
        <svg width={width} height={height} aria-hidden="true" className="pointer-events-none absolute inset-0">
          {edges.map((e) => {
            const from = places.get(e.fromLessonId)
            const to = places.get(e.toLessonId)
            if (from == null || to == null) return null
            const [x1, y1, x2, y2] = [from.x + WIDTH, from.y + HEIGHT / 2, to.x, to.y + HEIGHT / 2]
            const middle = (x1 + x2) / 2
            return (
              <path
                key={`${e.fromLessonId}-${e.toLessonId}`}
                d={`M${x1} ${y1} C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`}
                fill="none"
                stroke="var(--color-waiting)"
                strokeWidth={2}
              />
            )
          })}
        </svg>
        {nodes.map((node) => {
          const { Icon, label } = KIND[node.completionKind]
          const place = places.get(node.id)
          const details = [label, node.trackName, node.optional ? 'optional' : null].filter((d) => d != null)
          return (
            <button
              key={node.id}
              type="button"
              aria-pressed={node.id === selectedId}
              onClick={() => onSelect(node.id)}
              className={cn(
                'absolute flex flex-col justify-center gap-0.5 rounded-md border bg-node px-3 text-left',
                node.id === selectedId ? 'border-text' : 'border-border hover:border-text-muted'
              )}
              style={{ left: place?.x, top: place?.y, width: WIDTH, height: HEIGHT }}
            >
              <span className="w-full truncate text-sm font-semibold text-text">{node.title}</span>
              <span className="flex w-full items-center gap-1.5 text-xs text-text-muted">
                <Icon size={12} className="shrink-0" />
                <span className="truncate">{details.join(', ')}</span>
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

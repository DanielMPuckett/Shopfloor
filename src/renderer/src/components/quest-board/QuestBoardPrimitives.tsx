import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { GripVertical } from 'lucide-react'
import type { Quest, QuestStatus } from '@shared/ipc-types'
import {
  useDroppable
} from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { StateLabel } from '@components/ui/StateLabel'
import type { BoardRun } from '@renderer/lib/board-runs'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'

// ---------------------------------------------------------------------------
// Shared Kanban presentational pieces — extracted from QuestBoard.tsx (M3-08)
// so the cross-project board (CrossProjectBoard.tsx) can reuse the same
// card/column rendering instead of duplicating the Kanban markup.
// QuestBoard.tsx's own per-project data/drag logic is unchanged; only the
// presentational pieces moved here verbatim (plus the small, documented
// additions below).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Quest card
// ---------------------------------------------------------------------------

export interface QuestCardProps {
  quest: Quest
  onMove: (questId: string, status: QuestStatus) => void
  onDelete: (questId: string) => void
  dragHandleProps?: React.HTMLAttributes<HTMLSpanElement>
  isOverlay?: boolean
  /**
   * Added for the cross-project board (M3-08): shows which project a card
   * belongs to when cards from multiple projects share a column. Left
   * undefined (and rendered as nothing) by QuestBoard.tsx's per-project
   * usage, which never needs it.
   */
  projectLabel?: string
}

export function QuestCard({
  quest,
  onMove,
  onDelete,
  dragHandleProps,
  isOverlay,
  projectLabel
}: QuestCardProps): React.JSX.Element {
  const nextStatus: Partial<Record<QuestStatus, QuestStatus>> = {
    backlog: 'active',
    active: 'cleared',
  }
  const next = nextStatus[quest.status]
  const isCleared = quest.status === 'cleared'

  return (
    <div
      className="border-b px-3 py-3 cursor-default transition-colors duration-150"
      style={{
        background: isOverlay ? 'var(--color-node)' : 'transparent',
        borderColor: 'var(--color-border)',
        boxShadow: isOverlay ? 'var(--shadow-md)' : undefined
      }}
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        {dragHandleProps && (
          <span
            {...dragHandleProps}
            className="text-text-faint hover:text-text-muted text-xs select-none shrink-0"
            style={{ cursor: 'grab', touchAction: 'none' }}
            title="Drag to reorder or move"
          >
            <GripVertical size={14} aria-hidden="true" />
          </span>
        )}
        <span className="text-sm font-semibold text-text flex-1">{quest.title}</span>
        {quest.status === 'active' && <span className="text-2xs text-text-muted whitespace-nowrap">In progress</span>}
      </div>
      {projectLabel && (
        <div className="mb-1.5">
          <span
            className="text-2xs font-medium px-1.5 py-0.5 rounded-full"
            style={{ background: 'var(--color-bg-subtle)', color: 'var(--color-text-faint)' }}
          >
            {projectLabel}
          </span>
        </div>
      )}
      {quest.description && (
        <p
          className="text-xs text-text-muted mb-2 leading-relaxed"
          style={{
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {quest.description}
        </p>
      )}
      <div className="flex items-center justify-between mt-2">
        <div className="flex gap-1">
          {next && (
            <button
              onClick={() => onMove(quest.id, next)}
              className="text-2xs font-semibold px-2 py-1 rounded-md transition-colors text-text-muted hover:text-text hover:bg-bg-raised"
              style={{ border: '1px solid var(--color-border)' }}
            >
              {next === 'active' ? 'Start' : 'Mark done'}
            </button>
          )}
          {isCleared && (
            <button
              onClick={() => onMove(quest.id, 'active')}
              className="text-2xs font-semibold px-2 py-1 rounded-md transition-colors text-text-muted hover:text-text hover:bg-bg-raised"
              style={{ border: '1px solid var(--color-border)' }}
            >
              Reopen
            </button>
          )}
        </div>
        <button
          onClick={() => onDelete(quest.id)}
          className="text-2xs text-text-faint hover:text-error transition-colors px-1"
          title="Delete this item"
        >
          Delete
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sortable drag wrapper — keeps QuestCard's buttons fully clickable by
// restricting drag listeners to the grip handle, not the whole card.
// ---------------------------------------------------------------------------

export function SortableQuestCard({ quest, onMove, onDelete, projectLabel }: QuestCardProps): React.JSX.Element {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: quest.id
  })
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.35 : undefined
  }
  return (
    <div ref={setNodeRef} style={style}>
      <QuestCard
        quest={quest}
        onMove={onMove}
        onDelete={onDelete}
        dragHandleProps={{ ...attributes, ...listeners }}
        projectLabel={projectLabel}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Swimlane column
// ---------------------------------------------------------------------------

export interface SwimlaneColumnProps {
  label: string
  /** The column a dragged card lands in; left out for columns that runs fill. */
  status?: QuestStatus
  quests?: Quest[]
  runs?: BoardRun[]
  emptyMessage: string
  onMove?: (questId: string, status: QuestStatus) => void
  onDelete?: (questId: string) => void
  addForm?: React.ReactNode
  /** False on the cross-project board: a card can't move between projects' databases. */
  interactive?: boolean
  /** Per-card project name (cross-project board only). */
  projectLabelFor?: (quest: Quest) => string | undefined
  showProject?: boolean
}

function RunCard({ run, showProject }: { run: BoardRun; showProject: boolean }): React.JSX.Element {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  return (
    <button
      type="button"
      onClick={() => guardNavigate(() => navigate(run.to))}
      className="flex flex-col items-start gap-1 border-b border-border px-3 py-3 text-left -outline-offset-2 hover:bg-bg-raised"
    >
      <span className="text-sm font-semibold text-text [overflow-wrap:anywhere]">{run.title}</span>
      {showProject && <span className="text-2xs text-text-muted">{run.projectName}</span>}
      <StateLabel state={run.state} className="text-2xs">{run.label}</StateLabel>
    </button>
  )
}

export function SwimlaneColumn({
  label,
  status,
  quests = [],
  runs = [],
  emptyMessage,
  onMove = () => {},
  onDelete = () => {},
  addForm,
  interactive = true,
  projectLabelFor,
  showProject = false
}: SwimlaneColumnProps): React.JSX.Element {
  const droppable = interactive && status != null
  const { setNodeRef, isOver } = useDroppable({ id: status != null ? `col-${status}` : `runs-${label}`, disabled: !droppable })
  const count = quests.length + runs.length

  return (
    <section
      ref={droppable ? setNodeRef : undefined}
      aria-label={label}
      className="flex-1 min-w-40 flex flex-col border-l border-border first:border-l-0 transition-colors duration-150"
      style={{
        background: droppable && isOver
          ? 'color-mix(in srgb, var(--color-running) 8%, transparent)'
          : 'transparent'
      }}
    >
      <h2 className="px-3.5 py-2.5 flex items-center gap-2 text-sm font-semibold text-text">
        {label}
        <span className="text-xs font-normal text-text-faint">{count}</span>
      </h2>

      <div className="flex-1 overflow-y-auto flex flex-col">
        {addForm}
        {runs.map((run) => (
          <RunCard key={run.runId} run={run} showProject={showProject} />
        ))}
        {count === 0 && addForm == null && (
          <div className="py-8 px-3 text-center text-xs text-text-faint">{emptyMessage}</div>
        )}
        {droppable ? (
          <SortableContext items={quests.map((q) => q.id)} strategy={verticalListSortingStrategy}>
            {quests.map((q) => (
              <SortableQuestCard
                key={q.id}
                quest={q}
                onMove={onMove}
                onDelete={onDelete}
                projectLabel={projectLabelFor?.(q)}
              />
            ))}
          </SortableContext>
        ) : (
          quests.map((q) => (
            <QuestCard key={q.id} quest={q} onMove={onMove} onDelete={onDelete} projectLabel={projectLabelFor?.(q)} />
          ))
        )}
      </div>
    </section>
  )
}

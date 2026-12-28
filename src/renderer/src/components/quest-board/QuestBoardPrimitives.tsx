import * as React from 'react'
import type { Quest, QuestStatus } from '@shared/ipc-types'
import {
  useDroppable,
  type UniqueIdentifier
} from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'

// ---------------------------------------------------------------------------
// Shared Kanban presentational pieces — extracted from QuestBoard.tsx (M3-08)
// so the cross-project board (CrossProjectBoard.tsx) can reuse the same
// card/column rendering instead of duplicating the Kanban markup.
// QuestBoard.tsx's own per-project data/drag logic is unchanged; only the
// presentational pieces moved here verbatim (plus the small, documented
// additions below).
// ---------------------------------------------------------------------------

export const STATUS_COLUMN: Record<QuestStatus, { label: string; isActive: boolean }> = {
  backlog: { label: 'BACKLOG', isActive: false },
  active: { label: 'ACTIVE', isActive: true },
  cleared: { label: 'CLEARED', isActive: false },
}

export function XPBadge({ xp }: { xp: number }): React.JSX.Element {
  return (
    <span
      className="text-accent text-[10px] font-bold px-1.5 py-0.5 rounded-full"
      style={{ background: 'rgba(99,102,241,0.15)' }}
    >
      +{xp} XP
    </span>
  )
}

export function ProgressBar({ completed }: { completed: boolean }): React.JSX.Element {
  return (
    <div className="h-[3px] rounded-full overflow-hidden" style={{ background: 'var(--color-border)' }}>
      {completed && (
        <div className="h-full w-full rounded-full" style={{ background: 'var(--color-success)' }} />
      )}
    </div>
  )
}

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
      className="rounded-lg border p-3 cursor-default transition-colors duration-150"
      style={{
        background: 'var(--color-bg-raised)',
        borderColor: 'var(--color-border)',
        boxShadow: isOverlay ? '0 8px 24px rgba(0,0,0,0.35)' : undefined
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
            ⠿
          </span>
        )}
        <span className="text-[13px] font-semibold text-text flex-1">{quest.title}</span>
        <XPBadge xp={quest.xpReward} />
      </div>
      {projectLabel && (
        <div className="mb-1.5">
          <span
            className="text-[10px] font-medium px-1.5 py-0.5 rounded-full"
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
      <ProgressBar completed={isCleared} />
      <div className="flex items-center justify-between mt-2">
        <div className="flex gap-1">
          {next && (
            <button
              onClick={() => onMove(quest.id, next)}
              className="text-[11px] font-semibold px-2 py-1 rounded-md transition-colors text-text-muted hover:text-text hover:bg-bg-raised"
              style={{ border: '1px solid var(--color-border)' }}
            >
              {next === 'active' ? 'Start →' : 'Clear →'}
            </button>
          )}
          {isCleared && (
            <button
              onClick={() => onMove(quest.id, 'active')}
              className="text-[11px] font-semibold px-2 py-1 rounded-md transition-colors text-text-muted hover:text-text hover:bg-bg-raised"
              style={{ border: '1px solid var(--color-border)' }}
            >
              Reopen
            </button>
          )}
        </div>
        <button
          onClick={() => onDelete(quest.id)}
          className="text-[11px] text-text-faint hover:text-error transition-colors px-1"
          title="Delete quest"
        >
          ✕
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
  status: QuestStatus
  quests: Quest[]
  onMove: (questId: string, status: QuestStatus) => void
  onDelete: (questId: string) => void
  addForm?: React.ReactNode
  /**
   * Added for the cross-project board (M3-08): when false, cards render
   * read-only/non-draggable (no SortableContext, no drag handle) since
   * dragging a card between projects' separate per-project databases isn't
   * a supported operation. QuestBoard.tsx's per-project usage always passes
   * true (the default) and is otherwise unchanged.
   */
  interactive?: boolean
  /** Droppable id override — lets callers avoid id collisions when several
   * SwimlaneColumn instances for the same status exist on one page. */
  droppableId?: UniqueIdentifier
  /** Per-card project label lookup, keyed by quest id (cross-project board only). */
  projectLabelFor?: (quest: Quest) => string | undefined
}

export function SwimlaneColumn({
  status,
  quests,
  onMove,
  onDelete,
  addForm,
  interactive = true,
  droppableId,
  projectLabelFor
}: SwimlaneColumnProps): React.JSX.Element {
  const { setNodeRef, isOver } = useDroppable({ id: droppableId ?? `col-${status}` })
  const { label, isActive } = STATUS_COLUMN[status]
  const totalXP = quests.reduce((s, q) => s + q.xpReward, 0)

  const emptyMessages: Record<QuestStatus, string> = {
    backlog: 'No production orders queued',
    active: 'Factory floor is idle',
    cleared: 'No completed missions yet',
  }

  return (
    <div
      ref={interactive ? setNodeRef : undefined}
      className="flex-1 min-w-0 flex flex-col rounded-[10px] border transition-colors duration-150"
      style={{
        background: interactive && isOver
          ? 'rgba(99,102,241,0.08)'
          : isActive
            ? 'rgba(99,102,241,0.04)'
            : 'transparent',
        borderColor: interactive && isOver ? 'var(--color-accent)' : isActive ? 'rgba(99,102,241,0.2)' : 'transparent',
      }}
    >
      {/* Column header */}
      <div className="px-3.5 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className="text-[11px] font-bold tracking-widest"
            style={{ color: isActive ? 'var(--color-accent)' : 'var(--color-text-muted)' }}
          >
            {label}
          </span>
          <span
            className="text-[11px] px-1.5 py-0.5 rounded-full"
            style={{
              background: isActive ? 'rgba(99,102,241,0.15)' : 'var(--color-bg-raised)',
              color: isActive ? 'var(--color-accent)' : 'var(--color-text-faint)',
            }}
          >
            {quests.length}
          </span>
        </div>
        {totalXP > 0 && (
          <span className="text-[10px] text-text-faint">⚡ {totalXP} XP</span>
        )}
      </div>

      {/* Column body */}
      <div className="flex-1 overflow-y-auto px-2.5 pb-2.5 flex flex-col gap-2">
        {addForm}
        {quests.length === 0 && addForm == null && (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="text-2xl mb-2">
              {status === 'active' ? '⚙️' : status === 'cleared' ? '✓' : '📋'}
            </div>
            <div className="text-xs text-text-faint">{emptyMessages[status]}</div>
          </div>
        )}
        {interactive ? (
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
            <QuestCard
              key={q.id}
              quest={q}
              onMove={onMove}
              onDelete={onDelete}
              projectLabel={projectLabelFor?.(q)}
            />
          ))
        )}
      </div>
    </div>
  )
}

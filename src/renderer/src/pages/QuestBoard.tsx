import * as React from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { Quest, QuestStatus } from '@shared/ipc-types'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import {
  QuestCard,
  SwimlaneColumn
} from '@components/quest-board/QuestBoardPrimitives'
import { useBoardRuns, type BoardRun, type RunColumn } from '@renderer/lib/board-runs'

/** The two columns that hold the person's own items. Runs fill the rest. */
type QuestColumn = 'backlog' | 'cleared'

const columnOf = (quest: Quest): QuestColumn => (quest.status === 'cleared' ? 'cleared' : 'backlog')

// ---------------------------------------------------------------------------
// Add quest form (inline in Backlog column)
// ---------------------------------------------------------------------------

interface AddQuestFormProps {
  onAdd: (title: string) => Promise<void>
}

function AddQuestForm({ onAdd }: AddQuestFormProps): React.JSX.Element {
  const [title, setTitle] = React.useState('')
  const [loading, setLoading] = React.useState(false)

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    setLoading(true)
    try {
      await onAdd(trimmed)
      setTitle('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex gap-1.5 px-3 pb-3">
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        aria-label="Add an item"
        placeholder="Add an item"
        disabled={loading}
        className="min-w-0 flex-1 text-xs rounded-md px-2.5 py-1.5 outline-none placeholder:text-text-muted focus:ring-1 focus:ring-running disabled:opacity-50"
        style={{
          background: 'var(--color-bg-raised)',
          border: '1px solid var(--color-border)',
          color: 'var(--color-text)',
        }}
      />
      <button
        type="submit"
        disabled={!title.trim() || loading}
        className="text-xs font-semibold px-2.5 py-1.5 rounded-md transition-colors disabled:opacity-40"
        style={{
          background: 'var(--color-accent)',
          color: 'var(--color-on-accent)',
          border: 'none',
        }}
      >
        +
      </button>
    </form>
  )
}

// ---------------------------------------------------------------------------
// QuestBoard page
// ---------------------------------------------------------------------------

export function QuestBoard(): React.JSX.Element {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)

  const [quests, setQuests] = React.useState<Quest[]>([])
  const [loadError, setLoadError] = React.useState<string | null>(null)
  // Visual-only within-column order. Quests have no `order` column in the
  // schema, so a within-column drag reorders this local map but is never
  // persisted — it resets to created_at order on next refresh()/reload.
  const [localOrder, setLocalOrder] = React.useState<Record<QuestColumn, string[]>>({
    backlog: [],
    cleared: []
  })
  const [activeId, setActiveId] = React.useState<string | null>(null)

  const projectPath = project?.path ?? ''
  const shownProjects = React.useMemo(() => (project != null ? [project] : []), [project])
  const runs = useBoardRuns(shownProjects)

  React.useEffect(() => {
    setLocalOrder({
      backlog: quests.filter((q) => columnOf(q) === 'backlog').map((q) => q.id),
      cleared: quests.filter((q) => q.status === 'cleared').map((q) => q.id)
    })
  }, [quests])

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  )

  async function refresh(): Promise<void> {
    if (!projectId || !projectPath) return
    try {
      const loaded = await window.shopfloor.quests.list(projectPath, projectId)
      setQuests(loaded)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load the board')
    }
  }

  React.useEffect(() => {
    void refresh()
    // refresh reads only these two values; it is recreated on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, projectPath])

  async function handleAdd(title: string): Promise<void> {
    if (!projectId || !projectPath) return
    await window.shopfloor.quests.create(projectPath, projectId, {
      projectId,
      title,
      description: '',
      source: null,
      criteria: null,
      xpReward: 100,
    })
    await refresh()
  }

  async function handleMove(questId: string, status: QuestStatus): Promise<void> {
    if (!projectPath) return
    await window.shopfloor.quests.update(projectPath, questId, { status })
    await refresh()
  }

  async function handleDelete(questId: string): Promise<void> {
    if (!window.confirm('Delete this item? This cannot be undone.')) return
    if (!projectPath) return
    await window.shopfloor.quests.delete(projectPath, questId)
    await refresh()
  }

  function handleDragStart(event: DragStartEvent): void {
    setActiveId(event.active.id as string)
  }

  function handleDragEnd(event: DragEndEvent): void {
    setActiveId(null)
    const { active, over } = event
    if (!over) return

    const activeQuestId = active.id as string
    const activeQuest = quests.find((q) => q.id === activeQuestId)
    if (!activeQuest) return

    const overId = over.id as string
    const overQuest = quests.find((q) => q.id === overId)
    const target: QuestColumn = overId.startsWith('col-')
      ? (overId.slice(4) as QuestColumn)
      : columnOf(overQuest ?? activeQuest)

    if (target !== columnOf(activeQuest)) {
      // Cross-column drag changes status, which is saved.
      void handleMove(activeQuestId, target)
      return
    }

    // Same-column drag — reorder visually only (not persisted, see localOrder comment).
    setLocalOrder((prev) => {
      const list = prev[target]
      const oldIndex = list.indexOf(activeQuestId)
      const newIndex = overId.startsWith('col-') ? list.length - 1 : list.indexOf(overId)
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return prev
      return { ...prev, [target]: arrayMove(list, oldIndex, newIndex) }
    })
  }

  const questsById = React.useMemo(() => {
    const map = new Map<string, Quest>()
    for (const q of quests) map.set(q.id, q)
    return map
  }, [quests])

  function orderedQuestsFor(column: QuestColumn): Quest[] {
    return localOrder[column]
      .map((id) => questsById.get(id))
      .filter((q): q is Quest => q != null)
  }

  const activeQuest = activeId != null ? (questsById.get(activeId) ?? null) : null

  if (!project) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-sm">
        Project not found.
      </div>
    )
  }

  const backlog = orderedQuestsFor('backlog')
  const cleared = orderedQuestsFor('cleared')

  const runsIn = (column: RunColumn): BoardRun[] => runs.filter((r) => r.column === column)

  return (
    <div className="flex flex-col h-full bg-bg">
      {/* Page header */}
      <div
        className="px-5 py-3 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div>
          <h1 className="text-lg font-bold text-text">Board</h1>
          <p className="text-xs text-text-muted mt-0.5">
            {project.name} · {quests.length + runs.length} item{quests.length + runs.length !== 1 ? 's' : ''}
          </p>
        </div>
        <button
          onClick={() => navigate(`/projects/${projectId}/tasks`)}
          className="text-xs text-text-muted hover:text-text transition-colors"
        >
          ← Back to tasks
        </button>
      </div>

      {/* Error state */}
      {loadError && (
        <div className="px-5 py-3 text-sm" style={{ color: 'var(--color-error)' }}>
          {loadError}
        </div>
      )}

      {/* Kanban board */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        <div className="flex-1 flex overflow-x-auto overflow-y-hidden">
          <SwimlaneColumn
            label="Backlog"
            status="backlog"
            quests={backlog}
            emptyMessage="Nothing in the backlog"
            onMove={handleMove}
            onDelete={handleDelete}
            addForm={<AddQuestForm onAdd={handleAdd} />}
          />
          <SwimlaneColumn label="Running" runs={runsIn('running')} emptyMessage="Nothing running" />
          <SwimlaneColumn label="Needs you" runs={runsIn('needs-you')} emptyMessage="Nothing needs you" />
          <SwimlaneColumn label="In review" runs={runsIn('review')} emptyMessage="Nothing to review" />
          <SwimlaneColumn
            label="Done"
            status="cleared"
            quests={cleared}
            runs={runsIn('done')}
            emptyMessage="Nothing finished yet"
            onMove={handleMove}
            onDelete={handleDelete}
          />
        </div>
        <DragOverlay>
          {activeQuest && (
            <div style={{ width: 260 }}>
              <QuestCard quest={activeQuest} onMove={handleMove} onDelete={handleDelete} isOverlay />
            </div>
          )}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

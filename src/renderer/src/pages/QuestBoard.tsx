import * as React from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { Quest, QuestStatus } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Visual helpers
// ---------------------------------------------------------------------------

const STATUS_COLUMN: Record<QuestStatus, { label: string; isActive: boolean }> = {
  backlog: { label: 'BACKLOG', isActive: false },
  active: { label: 'ACTIVE', isActive: true },
  cleared: { label: 'CLEARED', isActive: false },
}

function XPBadge({ xp }: { xp: number }): React.JSX.Element {
  return (
    <span
      className="text-accent text-[10px] font-bold px-1.5 py-0.5 rounded-full"
      style={{ background: 'rgba(99,102,241,0.15)' }}
    >
      +{xp} XP
    </span>
  )
}

function ProgressBar({ completed }: { completed: boolean }): React.JSX.Element {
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

interface QuestCardProps {
  quest: Quest
  onMove: (questId: string, status: QuestStatus) => void
  onDelete: (questId: string) => void
}

function QuestCard({ quest, onMove, onDelete }: QuestCardProps): React.JSX.Element {
  const nextStatus: Partial<Record<QuestStatus, QuestStatus>> = {
    backlog: 'active',
    active: 'cleared',
  }
  const next = nextStatus[quest.status]
  const isCleared = quest.status === 'cleared'

  return (
    <div
      className="rounded-lg border p-3 cursor-default transition-colors duration-150"
      style={{ background: 'var(--color-bg-raised)', borderColor: 'var(--color-border)' }}
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        <span className="text-[13px] font-semibold text-text flex-1">{quest.title}</span>
        <XPBadge xp={quest.xpReward} />
      </div>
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
// Swimlane column
// ---------------------------------------------------------------------------

interface SwimlaneColumnProps {
  status: QuestStatus
  quests: Quest[]
  onMove: (questId: string, status: QuestStatus) => void
  onDelete: (questId: string) => void
  addForm?: React.ReactNode
}

function SwimlaneColumn({ status, quests, onMove, onDelete, addForm }: SwimlaneColumnProps): React.JSX.Element {
  const { label, isActive } = STATUS_COLUMN[status]
  const totalXP = quests.reduce((s, q) => s + q.xpReward, 0)

  const emptyMessages: Record<QuestStatus, string> = {
    backlog: 'No production orders queued',
    active: 'Factory floor is idle',
    cleared: 'No completed missions yet',
  }

  return (
    <div
      className="flex-1 min-w-0 flex flex-col rounded-[10px] border"
      style={{
        background: isActive ? 'rgba(99,102,241,0.04)' : 'transparent',
        borderColor: isActive ? 'rgba(99,102,241,0.2)' : 'transparent',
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
        {quests.length === 0 && !addForm && (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="text-2xl mb-2">
              {status === 'active' ? '⚙️' : status === 'cleared' ? '✓' : '📋'}
            </div>
            <div className="text-xs text-text-faint">{emptyMessages[status]}</div>
          </div>
        )}
        {quests.map((q) => (
          <QuestCard key={q.id} quest={q} onMove={onMove} onDelete={onDelete} />
        ))}
      </div>
    </div>
  )
}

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
    <form onSubmit={handleSubmit} className="flex gap-1.5 mb-1">
      <input
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="New production order…"
        disabled={loading}
        className="flex-1 text-xs rounded-md px-2.5 py-1.5 outline-none focus:ring-1 focus:ring-accent disabled:opacity-50"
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
          color: '#fff',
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

  const projectPath = project?.path ?? ''

  async function refresh(): Promise<void> {
    if (!projectId || !projectPath) return
    try {
      const loaded = await window.shopfloor.quests.list(projectPath, projectId)
      setQuests(loaded)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load quests')
    }
  }

  React.useEffect(() => {
    void refresh()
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
    if (!window.confirm('Delete this quest? This cannot be undone.')) return
    if (!projectPath) return
    await window.shopfloor.quests.delete(projectPath, questId)
    await refresh()
  }

  if (!project) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-sm">
        Project not found.
      </div>
    )
  }

  const backlog = quests.filter((q) => q.status === 'backlog')
  const active = quests.filter((q) => q.status === 'active')
  const cleared = quests.filter((q) => q.status === 'cleared')

  return (
    <div className="flex flex-col h-full bg-bg">
      {/* Page header */}
      <div
        className="px-5 py-3 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div>
          <h1 className="text-[15px] font-bold text-text">Production Orders</h1>
          <p className="text-xs text-text-muted mt-0.5">
            {project.name} · {quests.length} quest{quests.length !== 1 ? 's' : ''}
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
      <div className="flex-1 flex gap-3 p-4 overflow-hidden">
        <SwimlaneColumn
          status="backlog"
          quests={backlog}
          onMove={handleMove}
          onDelete={handleDelete}
          addForm={<AddQuestForm onAdd={handleAdd} />}
        />
        <SwimlaneColumn
          status="active"
          quests={active}
          onMove={handleMove}
          onDelete={handleDelete}
        />
        <SwimlaneColumn
          status="cleared"
          quests={cleared}
          onMove={handleMove}
          onDelete={handleDelete}
        />
      </div>
    </div>
  )
}

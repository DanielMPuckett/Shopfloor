import * as React from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { DimensionGradeHistory, ImprovementNotification } from '@shared/ipc-types'
import { RewriteSkillProposalsPanel } from '@components/RewriteSkillProposalsPanel'
import { hasAnyOverride, computeTotalOverrideCount } from './grade-history-overrides'

// ---------------------------------------------------------------------------
// Grade helpers
// ---------------------------------------------------------------------------

const GRADE_VALUE: Record<string, number> = { A: 4, B: 3, C: 2, D: 1, F: 0 }

function gradeColor(grade: string | undefined): string {
  if (grade === 'A' || grade === 'B') return 'var(--color-success, #22c55e)'
  if (grade === 'C') return 'var(--color-warning, #eab308)'
  return 'var(--color-error, #dc2626)'
}

// ---------------------------------------------------------------------------
// Sparkline — one hue, thin line mark, direct end labels (no legend needed
// since each dimension card is its own single-series chart).
// ---------------------------------------------------------------------------

function Sparkline({ points }: { points: DimensionGradeHistory['points'] }): React.JSX.Element {
  const width = 160
  const height = 32
  const pad = 4

  if (points.length === 1) {
    return (
      <div className="flex items-center gap-2" data-testid="sparkline-single">
        <span className="text-xs text-text-muted">Only one graded run so far</span>
      </div>
    )
  }

  const values = points.map((p) => GRADE_VALUE[p.grade] ?? 0)
  const stepX = (width - pad * 2) / (points.length - 1)
  const toY = (v: number): number => height - pad - (v / 4) * (height - pad * 2)

  const path = values.map((v, i) => `${i === 0 ? 'M' : 'L'} ${pad + i * stepX} ${toY(v)}`).join(' ')
  const lastGrade = points[points.length - 1]?.grade

  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={`Grade trend, most recent: ${lastGrade}`}
      data-testid="sparkline-multi"
    >
      <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinecap="round" />
      <circle
        cx={pad + (values.length - 1) * stepX}
        cy={toY(values[values.length - 1] ?? 0)}
        r={3}
        fill={gradeColor(lastGrade)}
      />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Dimension card
// ---------------------------------------------------------------------------

function DimensionCard({ history }: { history: DimensionGradeHistory }): React.JSX.Element {
  const latest = history.points[history.points.length - 1]
  const overridden = hasAnyOverride(history.points)

  return (
    <div
      className="rounded-md p-4 border"
      style={{ borderColor: 'var(--color-border)', background: 'var(--color-bg-raised)' }}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-text">{history.dimension}</span>
        <div className="flex items-center gap-1.5">
          {overridden && (
            <span
              data-testid={`override-indicator-${history.dimension}`}
              className="text-xs font-bold px-1.5 py-0.5 rounded"
              title="At least one graded run in this dimension had a recorded rule override"
              style={{ color: 'var(--color-warning, #eab308)', background: 'rgba(0,0,0,0.05)' }}
            >
              ⚠ override
            </span>
          )}
          {latest != null && (
            <span
              className="text-xs font-bold px-1.5 py-0.5 rounded"
              style={{ color: gradeColor(latest.grade), background: 'rgba(0,0,0,0.05)' }}
            >
              {latest.grade}
            </span>
          )}
        </div>
      </div>
      {history.points.length === 0 ? (
        <p className="text-xs text-text-muted">No runs graded yet for this dimension</p>
      ) : (
        <Sparkline points={history.points} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pending notifications
// ---------------------------------------------------------------------------

function NotificationRow({
  notification,
  onDismiss
}: {
  notification: ImprovementNotification
  onDismiss: (id: string) => void
}): React.JSX.Element {
  return (
    <div
      className="flex items-start justify-between gap-3 rounded-md p-3 border"
      style={{ borderColor: 'var(--color-border)' }}
    >
      <div>
        <div className="text-xs font-semibold text-text">
          {notification.dimension} · <span style={{ color: gradeColor(notification.grade) }}>{notification.grade}</span>
        </div>
        <p className="text-xs text-text-muted mt-0.5">{notification.suggestedAction}</p>
      </div>
      <button
        onClick={() => onDismiss(notification.id)}
        className="text-xs text-text-muted hover:text-text transition-colors shrink-0"
      >
        Dismiss
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function GradeHistory(): React.JSX.Element {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)

  const [history, setHistory] = React.useState<DimensionGradeHistory[]>([])
  const [notifications, setNotifications] = React.useState<ImprovementNotification[]>([])
  const [loadError, setLoadError] = React.useState<string | null>(null)

  const totalOverrideCount = React.useMemo(() => computeTotalOverrideCount(history), [history])

  const refresh = React.useCallback(() => {
    if (project == null || projectId == null) return
    setLoadError(null)
    Promise.all([
      window.shopfloor.grading.getHistory(project.path),
      window.shopfloor.improvement.listNotifications(project.path, projectId)
    ])
      .then(([h, n]) => {
        setHistory(h)
        setNotifications(n)
      })
      .catch((err: unknown) => {
        setLoadError(err instanceof Error ? err.message : 'Failed to load grade history')
      })
  }, [project, projectId])

  React.useEffect(() => {
    refresh()
  }, [refresh])

  React.useEffect(() => {
    const unsub = window.shopfloor.improvement.onNotificationCreated(() => refresh())
    return unsub
  }, [refresh])

  function handleDismiss(id: string): void {
    if (project == null) return
    setNotifications((prev) => prev.filter((n) => n.id !== id))
    window.shopfloor.improvement.dismissNotification(project.path, id).catch(() => {})
  }

  if (project == null) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-sm">
        Project not found.
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-bg">
      <div
        className="px-5 py-3 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div>
          <h1 className="text-[15px] font-bold text-text">Grade History</h1>
          <p className="text-xs text-text-muted mt-0.5">{project.name}</p>
        </div>
        <button
          onClick={() => navigate(`/projects/${projectId}/tasks`)}
          className="text-xs text-text-muted hover:text-text transition-colors"
        >
          ← Back to tasks
        </button>
      </div>

      {loadError && (
        <div className="px-5 py-3 text-sm" style={{ color: 'var(--color-error)' }}>
          {loadError}
        </div>
      )}

      <div className="flex-1 overflow-auto p-5 space-y-6">
        {totalOverrideCount > 0 && (
          <p className="text-xs text-text-muted" data-testid="override-summary-line">
            {totalOverrideCount} rule override{totalOverrideCount === 1 ? '' : 's'} across graded runs
          </p>
        )}
        {history.length === 0 ? (
          <p className="text-sm text-text-muted" data-testid="grade-history-empty">
            No runs graded yet. Run the self-improvement loop from Project Settings to get started.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3" data-testid="grade-history-grid">
            {history.map((h) => (
              <DimensionCard key={h.dimension} history={h} />
            ))}
          </div>
        )}

        {notifications.length > 0 && (
          <div>
            <h2 className="text-xs font-bold tracking-widest text-text-faint mb-2">PENDING NOTIFICATIONS</h2>
            <div className="space-y-2">
              {notifications.map((n) => (
                <NotificationRow key={n.id} notification={n} onDismiss={handleDismiss} />
              ))}
            </div>
          </div>
        )}

        {/* M5-10: rewrite_skill approval gate — pending proposals (old/new
            content + rationale) awaiting developer approve/reject. */}
        <RewriteSkillProposalsPanel projectPath={project.path} projectId={project.id} />
      </div>
    </div>
  )
}

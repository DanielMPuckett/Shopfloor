import * as React from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { Boss } from '@shared/ipc-types'

// Above this many active bosses, a flat per-boss list is overwhelming —
// show an aggregate count/HP breakdown by severity instead.
const AGGREGATE_THRESHOLD = 20

const SEVERITY_LABEL: Record<Boss['severity'], string> = { error: 'CRITICAL BOSSES', warning: 'MINOR BOSSES' }
const SEVERITY_ICON: Record<Boss['severity'], string> = { error: '👹', warning: '👾' }

function groupBySeverity(bosses: Boss[]): Record<Boss['severity'], Boss[]> {
  return {
    error: bosses.filter((b) => b.severity === 'error'),
    warning: bosses.filter((b) => b.severity === 'warning')
  }
}

function HpBar({ current, max }: { current: number; max: number }): React.JSX.Element {
  const pct = max > 0 ? Math.max(0, Math.min(100, (current / max) * 100)) : 0
  return (
    <div className="h-[5px] rounded-full overflow-hidden" style={{ background: 'var(--color-border)' }}>
      <div
        className="h-full rounded-full transition-all duration-300"
        style={{ width: `${pct}%`, background: 'var(--color-error)' }}
      />
    </div>
  )
}

function BossCard({ boss }: { boss: Boss }): React.JSX.Element {
  return (
    <div
      className="rounded-lg border p-3"
      style={{ background: 'var(--color-bg-raised)', borderColor: 'var(--color-border)' }}
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        <span className="text-[13px] font-semibold text-text truncate">{boss.rule}</span>
        <span className="text-[11px] text-text-faint shrink-0">
          {boss.currentHp}/{boss.maxHp} HP
        </span>
      </div>
      <div className="text-xs text-text-muted mb-2 truncate" title={boss.file}>
        {boss.file}:{boss.sampleLine}
        {boss.findingCount > 1 ? ` (×${boss.findingCount})` : ''}
      </div>
      <HpBar current={boss.currentHp} max={boss.maxHp} />
    </div>
  )
}

function SeverityOverviewRow({ severity, bosses }: { severity: Boss['severity']; bosses: Boss[] }): React.JSX.Element {
  const totalHp = bosses.reduce((sum, b) => sum + b.currentHp, 0)
  return (
    <div
      className="flex items-center justify-between rounded-lg border px-3.5 py-3"
      style={{ background: 'var(--color-bg-raised)', borderColor: 'var(--color-border)' }}
    >
      <div className="flex items-center gap-2">
        <span className="text-lg">{SEVERITY_ICON[severity]}</span>
        <span className="text-[13px] font-semibold text-text">{SEVERITY_LABEL[severity]}</span>
      </div>
      <div className="text-xs text-text-muted">
        {bosses.length} boss{bosses.length !== 1 ? 'es' : ''} · {totalHp.toLocaleString()} HP total
      </div>
    </div>
  )
}

function SeverityGroup({ severity, bosses }: { severity: Boss['severity']; bosses: Boss[] }): React.JSX.Element | null {
  if (bosses.length === 0) return null
  return (
    <div className="mb-4">
      <div className="flex items-center gap-2 mb-2 px-0.5">
        <span className="text-[11px] font-bold tracking-widest text-text-faint">
          {SEVERITY_ICON[severity]} {SEVERITY_LABEL[severity]}
        </span>
        <span
          className="text-[11px] px-1.5 py-0.5 rounded-full"
          style={{ background: 'var(--color-bg-raised)', color: 'var(--color-text-faint)' }}
        >
          {bosses.length}
        </span>
      </div>
      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        {bosses.map((b) => (
          <BossCard key={b.id} boss={b} />
        ))}
      </div>
    </div>
  )
}

export function BossFights(): React.JSX.Element {
  const { id: projectId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)
  const projectPath = project?.path ?? ''

  const [bosses, setBosses] = React.useState<Boss[]>([])
  const [loadError, setLoadError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!projectPath) return
    window.shopfloor.bosses
      .list(projectPath)
      .then(setBosses)
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Failed to load bosses'))
  }, [projectPath])

  if (!project) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-sm">
        Project not found.
      </div>
    )
  }

  // Active bosses only — defeated ones never surface here.
  const active = bosses.filter((b) => b.status === 'active')
  const grouped = groupBySeverity(active)
  const useAggregateView = active.length > AGGREGATE_THRESHOLD

  return (
    <div className="flex flex-col h-full bg-bg">
      <div
        className="px-5 py-3 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div>
          <h1 className="text-[15px] font-bold text-text">Boss Fights</h1>
          <p className="text-xs text-text-muted mt-0.5">
            {project.name} · {active.length} active boss{active.length !== 1 ? 'es' : ''}
          </p>
        </div>
        <button
          onClick={() => navigate(`/projects/${projectId}/quests`)}
          className="text-xs text-text-muted hover:text-text transition-colors"
        >
          ← Back to Quest Board
        </button>
      </div>

      {loadError && (
        <div className="px-5 py-3 text-sm" style={{ color: 'var(--color-error)' }}>
          {loadError}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        {active.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="text-2xl mb-2">🏆</div>
            <div className="text-sm text-text-muted">No bosses on the floor — tech debt is clear.</div>
          </div>
        ) : useAggregateView ? (
          <div className="flex flex-col gap-2">
            <SeverityOverviewRow severity="error" bosses={grouped.error} />
            <SeverityOverviewRow severity="warning" bosses={grouped.warning} />
          </div>
        ) : (
          <>
            <SeverityGroup severity="error" bosses={grouped.error} />
            <SeverityGroup severity="warning" bosses={grouped.warning} />
          </>
        )}
      </div>
    </div>
  )
}

import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Clock, GitPullRequest, AlertTriangle, LayoutGrid, PauseCircle } from 'lucide-react'
import { useAppStore } from '@stores/appStore'
import { useHubStore, type AttentionItem, type AttentionItemKind } from '@stores/hubStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'

// ---------------------------------------------------------------------------
// Hub — M3-07. The app's real root/landing screen (see App.tsx's
// RootRedirect): a single cross-project "needs you" list, replacing M3-06's
// ComingSoonPanel placeholder.
//
// Data comes entirely from hubStore.ts's fan-out aggregation (reusing
// CrossProjectBoard.tsx's M3-08 pattern — see that file's comment for the
// full reasoning on why this is a renderer-side fan-out over the existing
// per-project IPC calls rather than a new main-process aggregation
// channel). This component only renders what the store already computed and
// triggers its own refresh on mount/project-list change; AppShell.tsx keeps
// the same store fresh in the background for the rail badge.
//
// Per docs/DESIGN.md: "No cards or boxed containers. Lines divide regions" —
// rendered as a flat, line-divided list grouped by project (hubStore.ts
// sorts items by project name, then by urgency within a project), not a
// card grid.
// ---------------------------------------------------------------------------

const KIND_ICON: Record<AttentionItemKind, React.ReactNode> = {
  'failing-ci': <AlertTriangle size={14} />,
  'open-pr': <GitPullRequest size={14} />,
  'queued-run': <Clock size={14} />,
  'paused-run': <PauseCircle size={14} />
}

// DESIGN.md token names ("needs you" / "failed") reused via the same CSS var
// names the rest of the app already uses for them (see AppRail.tsx's badge,
// CrossProjectBoard.tsx's warning banner) rather than introducing new ones.
const KIND_COLOR: Record<AttentionItemKind, string> = {
  'failing-ci': 'var(--color-error, #e4572e)',
  'open-pr': 'var(--color-accent)',
  'queued-run': 'var(--color-warning, #f2b705)',
  // A paused run is the most actionable item (see hubStore.ts's
  // KIND_PRIORITY comment) — colored the same as a failing check, not the
  // more passive "waiting" warning color queued-run uses.
  'paused-run': 'var(--color-error, #e4572e)'
}

function groupByProject(items: AttentionItem[]): Array<{ projectId: string; projectName: string; items: AttentionItem[] }> {
  const groups: Array<{ projectId: string; projectName: string; items: AttentionItem[] }> = []
  for (const item of items) {
    const last = groups[groups.length - 1]
    if (last && last.projectId === item.projectId) {
      last.items.push(item)
    } else {
      groups.push({ projectId: item.projectId, projectName: item.projectName, items: [item] })
    }
  }
  return groups
}

export function Hub(): React.JSX.Element {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  const projects = useAppStore((s) => s.projects)

  const items = useHubStore((s) => s.items)
  const loading = useHubStore((s) => s.loading)
  const failedProjectNames = useHubStore((s) => s.failedProjectNames)
  const refresh = useHubStore((s) => s.refresh)

  // Immediate refresh on mount / whenever the project list changes — don't
  // make opening Hub wait on AppShell's background poll interval.
  React.useEffect(() => {
    void refresh(projects)
  }, [projects, refresh])

  const groups = React.useMemo(() => groupByProject(items), [items])

  function handleItemClick(item: AttentionItem): void {
    guardNavigate(() => navigate(item.to))
  }

  return (
    <div className="flex flex-col h-full bg-bg">
      <div
        className="px-5 py-3 border-b flex items-center justify-between"
        style={{ borderColor: 'var(--color-border)' }}
      >
        <div>
          <h1 className="text-[15px] font-bold text-text">Hub</h1>
          <p className="text-xs text-text-muted mt-0.5">
            {items.length} item{items.length !== 1 ? 's' : ''} across {projects.length} project
            {projects.length !== 1 ? 's' : ''} need{items.length === 1 ? 's' : ''} you
          </p>
        </div>
        <button
          onClick={() => void refresh(projects)}
          disabled={loading}
          className="text-xs font-medium rounded-md px-2.5 py-1.5"
          style={{
            color: 'var(--color-text-muted)',
            border: '1px solid var(--color-border)',
            background: 'var(--color-bg-raised)'
          }}
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {failedProjectNames.length > 0 && (
        <div className="px-5 py-2 text-xs" style={{ color: 'var(--color-warning, #d97706)' }}>
          Couldn't load run status for: {failedProjectNames.join(', ')}
        </div>
      )}

      {projects.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-text-muted text-sm">
          No projects registered yet.
        </div>
      ) : items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-2 text-text-muted text-sm">
          <LayoutGrid size={32} className="text-text-faint" />
          Nothing needs you right now.
        </div>
      ) : (
        <div className="flex-1 overflow-auto">
          {groups.map((group) => (
            <div key={group.projectId} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
              <div
                className="px-5 pt-3 pb-1 text-xs font-semibold uppercase tracking-wider"
                style={{ color: 'var(--color-text-faint)' }}
              >
                {group.projectName}
              </div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  className="flex w-full items-center gap-3 px-5 py-2 text-left hover:bg-bg-raised transition-colors focus-visible:outline-none focus-visible:ring-2"
                >
                  <span style={{ color: KIND_COLOR[item.kind] }}>{KIND_ICON[item.kind]}</span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-text truncate">{item.title}</span>
                    <span className="block text-xs text-text-muted truncate">{item.detail}</span>
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

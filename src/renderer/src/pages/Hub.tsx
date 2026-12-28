import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Clock, GitPullRequest, AlertTriangle, PauseCircle, Plus } from 'lucide-react'
import { useAppStore } from '@stores/appStore'
import { useHubStore, type AttentionItem, type AttentionItemKind, type ProjectActivity } from '@stores/hubStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import type { Project } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Hub — M3-07. The app's real root/landing screen (see App.tsx's
// RootRedirect): the cross-project "needs you" list beside every registered
// project, per the Hub row in docs/DESIGN.md.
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
// names the rest of the app already uses for them (see TopBar.tsx's count,
// CrossProjectBoard.tsx's warning banner) rather than introducing new ones.
const KIND_COLOR: Record<AttentionItemKind, string> = {
  'failing-ci': 'var(--color-error)',
  'open-pr': 'var(--color-warning)',
  'queued-run': 'var(--color-text-faint)',
  // A paused run is the most actionable item (see hubStore.ts's
  // KIND_PRIORITY comment) — colored the same as a failing check, not the
  // quiet waiting colour queued-run uses.
  'paused-run': 'var(--color-error)'
}

function groupByProject(items: AttentionItem[]): Array<{ projectId: string; projectName: string; items: AttentionItem[] }> {
  const groups: Array<{ projectId: string; projectName: string; items: AttentionItem[] }> = []
  for (const item of items) {
    const last = groups[groups.length - 1]
    if (last?.projectId === item.projectId) {
      last.items.push(item)
    } else {
      groups.push({ projectId: item.projectId, projectName: item.projectName, items: [item] })
    }
  }
  return groups
}

function ProjectRow({
  project,
  activity,
  onOpen
}: {
  project: Project
  activity?: ProjectActivity
  onOpen: () => void
}): React.JSX.Element {
  return (
    <li className="border-b border-border">
      <button
        data-testid={`hub-project-${project.id}`}
        onClick={onOpen}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left -outline-offset-2 transition-colors hover:bg-bg-raised"
      >
        <span className="min-w-40 flex-1">
          <span className="block truncate text-base font-semibold text-text">{project.name}</span>
          <span className="block truncate font-mono text-xs text-text-muted" title={project.path}>
            {project.path}
          </span>
        </span>
        {activity !== undefined && (
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            {activity.needsYou > 0 && (
              <StateLabel state="needs-you">
                {activity.needsYou} need{activity.needsYou === 1 ? 's' : ''} you
              </StateLabel>
            )}
            {activity.running > 0 && <StateLabel state="running">{activity.running} running</StateLabel>}
            {activity.queued > 0 && <StateLabel state="waiting">{activity.queued} queued</StateLabel>}
          </span>
        )}
      </button>
    </li>
  )
}

export function Hub(): React.JSX.Element {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  const projects = useAppStore((s) => s.projects)

  const items = useHubStore((s) => s.items)
  const activity = useHubStore((s) => s.activity)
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
          <h1 className="text-lg font-bold text-text">Hub</h1>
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
        <div className="px-5 py-2 text-xs" style={{ color: 'var(--color-warning)' }}>
          Couldn't load run status for: {failedProjectNames.join(', ')}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-auto lg:flex-row lg:overflow-hidden">
        <section
          aria-labelledby="hub-needs-you"
          className="shrink-0 border-b border-border bg-bg-subtle lg:w-[340px] lg:overflow-auto lg:border-b-0 lg:border-r"
        >
          <h2 id="hub-needs-you" className="flex h-12 items-center px-5 text-sm font-semibold text-text-muted">
            Needs you
          </h2>
          {items.length === 0 ? (
            <p className="px-5 py-2 text-sm text-text-muted">Nothing needs you right now.</p>
          ) : (
            groups.map((group) => (
              <div key={group.projectId} className="border-b border-border">
                <div className="px-5 pb-1 pt-3 text-xs font-semibold text-text-faint">{group.projectName}</div>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleItemClick(item)}
                    className="flex w-full items-center gap-3 px-5 py-2 text-left -outline-offset-2 transition-colors hover:bg-bg-raised"
                  >
                    <span style={{ color: KIND_COLOR[item.kind] }}>{KIND_ICON[item.kind]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-text">{item.title}</span>
                      <span className="block truncate text-xs text-text-muted">{item.detail}</span>
                    </span>
                  </button>
                ))}
              </div>
            ))
          )}
        </section>

        <section aria-labelledby="hub-projects" className="min-w-0 flex-1 lg:overflow-auto">
          <div className="flex h-12 items-center justify-between pl-5 pr-2">
            <h2 id="hub-projects" className="text-sm font-semibold text-text-muted">
              Projects
            </h2>
            <Button variant="ghost" size="sm" onClick={() => guardNavigate(() => navigate('/empty'))}>
              <Plus size={14} /> Add project
            </Button>
          </div>
          {projects.length === 0 ? (
            <p className="px-5 py-2 text-sm text-text-muted">No projects registered yet.</p>
          ) : (
            <ul role="list" className="border-t border-border">
              {projects.map((project) => (
                <ProjectRow
                  key={project.id}
                  project={project}
                  activity={activity[project.id]}
                  onOpen={() => guardNavigate(() => navigate(`/projects/${project.id}/tasks`))}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

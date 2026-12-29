import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarClock, Clock, GitPullRequest, AlertTriangle, PauseCircle, Plus, RefreshCw } from 'lucide-react'
import { useAppStore } from '@stores/appStore'
import { useHubStore, type AttentionItem, type AttentionItemKind, type ProjectActivity } from '@stores/hubStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { StartTaskForm } from '@components/StartTaskForm'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { relativeTime } from '@renderer/lib/relative-time'
import type { AutomaticStartRef, Project } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// Hub — M3-07. The app's real root/landing screen (see App.tsx's
// RootRedirect): a task box, then every registered project beside the
// cross-project "needs you" list, per the Hub row in docs/DESIGN.md.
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
// rendered as flat, line-divided lists, not a card grid.
// ---------------------------------------------------------------------------

const KIND_ICON: Record<AttentionItemKind, React.ReactNode> = {
  'failing-ci': <AlertTriangle size={14} />,
  'open-pr': <GitPullRequest size={14} />,
  'queued-run': <Clock size={14} />,
  'paused-run': <PauseCircle size={14} />,
  'missed-start': <CalendarClock size={14} />,
  'failed-start': <AlertTriangle size={14} />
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
  'paused-run': 'var(--color-error)',
  'missed-start': 'var(--color-warning)',
  'failed-start': 'var(--color-error)'
}

const KIND_ACTION: Record<AttentionItemKind, string> = {
  'failing-ci': 'See failure',
  'open-pr': 'Review',
  'queued-run': 'Open',
  'paused-run': 'Answer',
  'missed-start': 'Run now',
  'failed-start': 'Open'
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
            {activity.running > 0 && <StateLabel state="running">{activity.running} running</StateLabel>}
            {activity.queued > 0 && <StateLabel state="waiting">{activity.queued} queued</StateLabel>}
            {activity.running === 0 && activity.queued === 0 && (
              <span className="text-text-muted">
                {activity.lastActiveAt === null ? 'No tasks yet' : relativeTime(activity.lastActiveAt)}
              </span>
            )}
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

  function answerMissed(start: AutomaticStartRef, run: boolean): void {
    window.shopfloor.starts
      .answer(start, run)
      .catch((err: unknown) => toast.error('Could not start the pipeline', { description: errorReason(err, 'Try again.') }))
      .finally(() => void refresh(projects))
  }

  function handleItemClick(item: AttentionItem): void {
    if (item.start != null) {
      answerMissed(item.start, true)
      return
    }
    guardNavigate(() => navigate(item.to))
  }

  return (
    <div className="flex min-h-full flex-col bg-bg">
      {projects.length > 0 && <StartTaskForm projects={projects} />}

      {failedProjectNames.length > 0 && (
        <div className="border-b border-border px-5 py-2 text-xs text-warning">
          Couldn't load run status for: {failedProjectNames.join(', ')}
        </div>
      )}

      <div className="flex flex-1 flex-col lg:flex-row">
        <section aria-labelledby="hub-projects" className="min-w-0 lg:flex-[7]">
          <div className="flex h-12 items-center justify-between pl-5 pr-2">
            <h2 id="hub-projects" className="text-base font-semibold text-text">
              Projects
            </h2>
            <Button variant="ghost" size="sm" onClick={() => guardNavigate(() => navigate('/empty'))}>
              <Plus size={14} /> Add project
            </Button>
          </div>
          {projects.length === 0 ? (
            <p className="border-t border-border px-5 py-3 text-sm text-text-muted">No projects registered yet.</p>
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

        <section
          aria-labelledby="hub-needs-you"
          className="min-w-0 border-border bg-bg-subtle lg:flex-[5] lg:border-l"
        >
          <div className="flex h-12 items-center justify-between pl-5 pr-2">
            <h2 id="hub-needs-you" className="text-base font-semibold text-text">
              Needs you
            </h2>
            <Button variant="ghost" size="sm" disabled={loading} onClick={() => void refresh(projects)}>
              <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
            </Button>
          </div>
          {items.length === 0 ? (
            <p className="border-t border-border px-5 py-3 text-sm text-text-muted">Nothing needs you right now.</p>
          ) : (
            <ul role="list" className="border-t border-border">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 border-b border-border px-5 py-3">
                  <span className="shrink-0" style={{ color: KIND_COLOR[item.kind] }}>
                    {KIND_ICON[item.kind]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-base font-semibold text-text" title={item.title}>
                      {item.title}
                    </span>
                    <span className="block text-sm text-text-muted">{item.detail}</span>
                    <span className="block truncate text-xs text-text-muted">{item.projectName}</span>
                  </span>
                  {item.start != null && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0"
                      aria-label={`Skip: ${item.title}`}
                      onClick={() => item.start != null && answerMissed(item.start, false)}
                    >
                      Skip
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    aria-label={`${KIND_ACTION[item.kind]}: ${item.title}`}
                    onClick={() => handleItemClick(item)}
                  >
                    {KIND_ACTION[item.kind]}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

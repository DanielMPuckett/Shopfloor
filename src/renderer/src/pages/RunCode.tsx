import * as React from 'react'
import { useParams } from 'react-router-dom'
import { Code2 } from 'lucide-react'
import { useAppStore } from '@stores/appStore'
import { ComingSoonPanel } from '@components/ComingSoonPanel'
import { CodeScreen } from '@components/code/CodeScreen'
import type { WorktreeSession } from '@shared/ipc-types'

// M4-09: the run/task-scoped sibling of `ProjectCode.tsx`, reached from a
// run's own context (`MissionHUD`'s "Open code" link, shown once a run has
// started) rather than `ProjectBar`'s project-nav Code tab.
//
// Per the ticket's scoping decision, this route resolves the run's actual
// worktree — via `worktree_sessions`, looked up by `run_id`
// (`window.shopfloor.worktrees.getForRun`, backed by
// `worktree/manager.ts`'s `getSessionForRun`) — and scopes every component
// to that worktree's path/session id, never the project's main checkout.
export function RunCode(): React.JSX.Element {
  const { id: projectId, runId } = useParams<{ id: string; runId: string }>()
  const projects = useAppStore((s) => s.projects)
  const theme = useAppStore((s) => s.theme)
  const project = projects.find((p) => p.id === projectId)

  const [session, setSession] = React.useState<WorktreeSession | null>(null)
  const [loaded, setLoaded] = React.useState(false)

  React.useEffect(() => {
    setSession(null)
    setLoaded(false)
    if (projectId == null || runId == null) return

    let cancelled = false
    window.shopfloor.worktrees
      .getForRun(projectId, runId)
      .then((result) => {
        if (cancelled) return
        setSession(result)
        setLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [projectId, runId])

  if (project == null || runId == null) {
    return (
      <ComingSoonPanel
        icon={<Code2 size={48} />}
        title="Code"
        blurb="Project not found."
      />
    )
  }

  if (!loaded) {
    return (
      <div
        className="flex h-full w-full items-center justify-center text-sm"
        style={{ color: 'var(--color-text-muted)' }}
      >
        Loading worktree…
      </div>
    )
  }

  // No worktree row exists for this run — it may never have created one
  // (e.g. the pipeline has no steps that need one yet) or it was already
  // torn down. Rather than silently substituting the main checkout path
  // (which would mislabel it as "this run's worktree" and defeat the
  // AC's distinct-path requirement), this is its own honest empty state.
  if (session == null) {
    return (
      <div
        data-testid="run-code-no-worktree"
        className="flex h-full w-full items-center justify-center p-6 text-center text-sm"
        style={{ color: 'var(--color-text-muted)' }}
      >
        No worktree found for this run — it may not have created a sandboxed
        environment yet, or it was already cleaned up.
      </div>
    )
  }

  return (
    <CodeScreen
      rootPath={session.path}
      projectPath={project.path}
      theme={theme}
      runId={runId}
      worktreeSessionId={session.id}
      terminalLabel={`run ${runId.slice(0, 8)}`}
    />
  )
}

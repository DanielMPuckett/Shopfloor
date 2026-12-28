import * as React from 'react'
import { useParams } from 'react-router-dom'
import type { GithubProjectSetup } from '@shared/ipc-types'
import { errorMessage } from '@renderer/lib/utils'
import { ClipboardCheck } from 'lucide-react'
import { useAppStore } from '@stores/appStore'
import { ComingSoonPanel } from '@components/ComingSoonPanel'
import { PullRequestReviewPanel } from '@components/PullRequestReviewPanel'
import { GithubProjectSetupPanel } from '@components/GithubProjectSetupPanel'
import { HeldAfterMergePanel } from '@components/HeldAfterMergePanel'

// Per-project "Review" destination. M3-04 built the GitHub PR-review
// integration at the service layer; M3-09 (this component) is the first
// renderer UI built on top of it — the real PR review/approve flow, with
// the comprehension gate for the "Full" explanation level.
export function ProjectReview(): React.JSX.Element {
  const { id: projectId } = useParams<{ id: string }>()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)

  if (project == null) {
    return (
      <ComingSoonPanel
        icon={<ClipboardCheck size={48} />}
        title="Review"
        blurb="Project not found."
      />
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ flex: 2, minHeight: 0 }}>
        <GithubReview key={project.path} projectPath={project.path} />
      </div>
      {/* M5-02: merge-commit attribution + "held after merge" status —
          manual flag + the git-blame-derived suggestion queue's
          confirm/reject UI, both independent of whether a PR is still open. */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', borderTop: '1px solid var(--color-border)' }}>
        <HeldAfterMergePanel projectPath={project.path} />
      </div>
    </div>
  )
}

/** The project's pull requests, or the way to connect GitHub while there is none. */
function GithubReview({ projectPath }: { projectPath: string }): React.JSX.Element {
  const [setup, setSetup] = React.useState<GithubProjectSetup | null>(null)
  const [changing, setChanging] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async (): Promise<void> => {
    try {
      setSetup(await window.shopfloor.github.getProjectSetup(projectPath))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [projectPath])

  React.useEffect(() => {
    void load()
  }, [load])

  if (error != null) {
    return (
      <p role="alert" className="p-5 text-sm text-error">
        {error}
      </p>
    )
  }
  if (setup == null) return <p className="p-5 text-sm text-text-muted">Loading…</p>

  const ready = setup.connected && setup.repo != null
  if (ready && !changing) {
    return <PullRequestReviewPanel projectPath={projectPath} onSetUpGithub={() => setChanging(true)} />
  }
  return (
    <GithubProjectSetupPanel
      projectPath={projectPath}
      setup={setup}
      onChanged={load}
      onDone={() => void load().then(() => setChanging(false))}
      onCancel={ready ? () => setChanging(false) : undefined}
    />
  )
}

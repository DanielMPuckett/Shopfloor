import * as React from 'react'
import { useParams } from 'react-router-dom'
import { ClipboardCheck } from 'lucide-react'
import { useAppStore } from '@stores/appStore'
import { ComingSoonPanel } from '@components/ComingSoonPanel'
import { PullRequestReviewPanel } from '@components/PullRequestReviewPanel'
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
        <PullRequestReviewPanel projectPath={project.path} />
      </div>
      {/* M5-02: merge-commit attribution + "held after merge" status —
          manual flag + the git-blame-derived suggestion queue's
          confirm/reject UI, both independent of whether a PR is still open. */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', borderTop: '1px solid var(--color-border, #414b4f)' }}>
        <HeldAfterMergePanel projectPath={project.path} />
      </div>
    </div>
  )
}

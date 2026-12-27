import * as React from 'react'
import { useParams } from 'react-router-dom'
import { Code2 } from 'lucide-react'
import { useAppStore } from '@stores/appStore'
import { ComingSoonPanel } from '@components/ComingSoonPanel'
import { CodeScreen } from '@components/code/CodeScreen'

// M4-09: per-project "Code" destination, reached via `ProjectBar`'s Code
// tab — i.e. project nav, not a run/task context. Per the ticket's scoping
// decision, every component here gets the project's own main checkout
// path, and `null` for the run/worktree-dependent props: `PreviewPane` and
// `LogsPane` fall back to their existing "no worktree"/"no run" empty
// states (both already correct, built in M4-07/M4-08). See `RunCode.tsx`
// for the run-scoped sibling route, which resolves an actual worktree
// instead of the checkout.
export function ProjectCode(): React.JSX.Element {
  const { id: projectId } = useParams<{ id: string }>()
  const projects = useAppStore((s) => s.projects)
  const theme = useAppStore((s) => s.theme)
  const project = projects.find((p) => p.id === projectId)

  if (project == null) {
    return (
      <ComingSoonPanel
        icon={<Code2 size={48} />}
        title="Code"
        blurb="Project not found."
      />
    )
  }

  return (
    <CodeScreen
      rootPath={project.path}
      projectPath={project.path}
      theme={theme}
      runId={null}
      worktreeSessionId={null}
      terminalLabel="main"
    />
  )
}

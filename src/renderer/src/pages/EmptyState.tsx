import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@components/ui/Button'
import { FolderOpen, GitBranch, FilePlus } from 'lucide-react'
import { ProjectSetupWizard, type WizardConfig } from '@components/ProjectSetupWizard'
import { useAppStore } from '@stores/appStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'
import type { Project } from '@shared/ipc-types'
import type { ProjectFacts } from '@shared/starter-pipelines'

// ---------------------------------------------------------------------------
// Project picker — M3-06 nav restructure. The old Sidebar.tsx used to list
// all registered projects in an always-visible column so one could be opened
// at any time. TopBar has no room for that list,
// and ProjectBar only renders once a project is already open — so this page
// (the "/" → "/empty" landing, unaffected by this ticket's routing) is now
// also where you pick a project to open when none is active yet. Keeps the
// `sidebar-project-{slug}` testid used by the e2e/smoke suite unchanged.
// ---------------------------------------------------------------------------

function ProjectPicker({ projects }: { projects: Project[] }): React.JSX.Element | null {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)

  if (projects.length === 0) return null

  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <div
        className="text-xs font-semibold text-center"
        style={{ color: 'var(--color-text-muted)' }}
      >
        Open a project
      </div>
      <ul role="list" className="space-y-0.5">
        {projects.map((project) => {
          const slug = project.name.toLowerCase().replace(/\s+/g, '-')
          return (
            <li key={project.id}>
              <button
                data-testid={`sidebar-project-${slug}`}
                onClick={() => guardNavigate(() => navigate(`/projects/${project.id}/tasks`))}
                className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors text-text-muted hover:text-text hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2"
              >
                <FolderOpen size={16} className="shrink-0" />
                <span className="truncate">{project.name}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function EmptyState(): React.JSX.Element {
  const projects = useAppStore((s) => s.projects)
  const setProjects = useAppStore((s) => s.setProjects)
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId)

  const navigate = useNavigate()

  const [pending, setPending] = React.useState<{ project: Project; facts: ProjectFacts } | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [cloneUrl, setCloneUrl] = React.useState('')
  const [newProjectName, setNewProjectName] = React.useState('')

  // Shared by open-folder, clone, and new. A project that already has
  // pipelines is ready: setting it up again would write over them.
  async function finishAddingProject(project: Project): Promise<void> {
    const facts = await window.shopfloor.projects.getFacts(project.path)
    setProjects(await window.shopfloor.projects.list())
    setActiveProjectId(project.id)
    if (facts.hasPipelines) navigate(`/projects/${project.id}/tasks`)
    else setPending({ project, facts })
  }

  async function handleOpenProject(): Promise<void> {
    setError(null)
    setLoading(true)
    try {
      // Ask main process to show folder picker; if shopfloor.yaml already exists,
      // the project is registered and returned immediately.
      const project = await window.shopfloor.projects.openDialog()
      if (!project) return // user cancelled
      await finishAddingProject(project)
    } catch {
      setError('Could not open project. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleCloneProject(): Promise<void> {
    if (!cloneUrl.trim()) return
    setError(null)
    setLoading(true)
    try {
      const project = await window.shopfloor.projects.clone(cloneUrl.trim())
      setCloneUrl('')
      await finishAddingProject(project)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not clone repository. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleCreateNewProject(): Promise<void> {
    if (!newProjectName.trim()) return
    setError(null)
    setLoading(true)
    try {
      const project = await window.shopfloor.projects.createNew(newProjectName.trim())
      setNewProjectName('')
      await finishAddingProject(project)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create project. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleWizardComplete(config: WizardConfig): Promise<void> {
    if (pending == null) return
    setError(null)
    setLoading(true)
    try {
      await window.shopfloor.projects.createYaml(pending.project.path, config)
      setProjects(await window.shopfloor.projects.list())
      navigate(`/projects/${pending.project.id}/tasks`)
    } catch {
      setError('Failed to create shopfloor.yaml. Please try again.')
    } finally {
      setPending(null)
      setLoading(false)
    }
  }

  function handleWizardCancel(): void {
    setPending(null)
  }

  return (
    <>
      <div
        data-testid="empty-state"
        className="flex h-full flex-col items-center justify-center gap-4 text-text"
      >
        <FolderOpen size={48} className="text-text-muted" />
        {projects.length === 0 ? (
          <>
            <h2 className="text-xl font-semibold">No projects registered yet</h2>
            <p className="text-text-muted">
              Register a project folder to get started with Shopfloor.
            </p>
          </>
        ) : (
          <>
            <h2 className="text-xl font-semibold">Open a project, or register another</h2>
            <ProjectPicker projects={projects} />
          </>
        )}
        {error && (
          <p className="text-sm text-error">
            {error}
          </p>
        )}
        <Button
          variant="default"
          disabled={loading}
          onClick={() => void handleOpenProject()}
        >
          <FolderOpen size={16} />
          {loading ? 'Opening…' : 'Open Project'}
        </Button>

        <div className="flex w-full max-w-sm flex-col gap-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={cloneUrl}
              onChange={(e) => setCloneUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
              aria-label="Repository URL to clone"
              disabled={loading}
              className="w-full rounded-md border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--color-bg-subtle)',
                borderColor: 'var(--color-border)',
                color: 'var(--color-text)'
              }}
            />
            <Button
              variant="secondary"
              disabled={loading || !cloneUrl.trim()}
              onClick={() => void handleCloneProject()}
            >
              <GitBranch size={16} />
              Clone
            </Button>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              placeholder="New project name"
              aria-label="New project name"
              disabled={loading}
              className="w-full rounded-md border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--color-bg-subtle)',
                borderColor: 'var(--color-border)',
                color: 'var(--color-text)'
              }}
            />
            <Button
              variant="secondary"
              disabled={loading || !newProjectName.trim()}
              onClick={() => void handleCreateNewProject()}
            >
              <FilePlus size={16} />
              New
            </Button>
          </div>
        </div>
      </div>

      {pending != null && (
        <ProjectSetupWizard
          open
          projectPath={pending.project.path}
          facts={pending.facts}
          onComplete={(config) => void handleWizardComplete(config)}
          onCancel={handleWizardCancel}
        />
      )}
    </>
  )
}

import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Boxes, FolderOpen, GitBranch, FilePlus } from 'lucide-react'
import { ModelPicker } from '@components/pipeline/ModelPicker'
import { Hint } from '@components/ui/Hint'
import { errorReason } from '@renderer/lib/error-reason'
import { ProjectSetupWizard, type WizardConfig } from '@components/ProjectSetupWizard'
import { useAppStore } from '@stores/appStore'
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

  if (projects.length === 0) return null

  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <div
        className="text-xs font-semibold text-center"
        style={{ color: 'var(--color-text-muted)' }}
      >
        Your projects
      </div>
      <ul role="list" className="space-y-0.5">
        {projects.map((project) => {
          const slug = project.name.toLowerCase().replace(/\s+/g, '-')
          return (
            <li key={project.id}>
              <button
                data-testid={`sidebar-project-${slug}`}
                onClick={() => navigate(`/projects/${project.id}/tasks`)}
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
  const [source, setSource] = React.useState<'clone' | 'new' | 'sample' | null>(null)
  const [sampleModel, setSampleModel] = React.useState('')

  // Shared by open-folder, clone, and new. A project that already has
  // pipelines is ready: setting it up again would write over them.
  async function finishAddingProject(project: Project): Promise<void> {
    const facts = await window.shopfloor.projects.getFacts(project.path)
    setProjects(await window.shopfloor.projects.list())
    setActiveProjectId(project.id)
    if (facts.hasPipelines) void navigate(`/projects/${project.id}/tasks`)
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

  async function handleCreateSample(): Promise<void> {
    setError(null)
    setLoading(true)
    try {
      const { project } = await window.shopfloor.projects.createSample(sampleModel)
      setProjects(await window.shopfloor.projects.list())
      setActiveProjectId(project.id)
      void navigate(`/projects/${project.id}/board`)
    } catch (err) {
      setError(errorReason(err, 'The sample could not be made. Please try again.'))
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
      void navigate(`/projects/${pending.project.id}/tasks`)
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
        <h1 className="text-xl font-semibold">Add a project</h1>
        {projects.length === 0 && (
          <p className="text-text-muted">A project is a folder of code that agents can work on.</p>
        )}
        {error && (
          <p className="text-sm text-error">
            {error}
          </p>
        )}
        <div role="group" aria-label="Where the project is" className="flex flex-wrap justify-center gap-2">
          <Button variant="default" disabled={loading} onClick={() => void handleOpenProject()}>
            <FolderOpen size={16} />
            {loading ? 'Opening…' : 'Open project'}
          </Button>
          <Button variant="secondary" aria-expanded={source === 'clone'} onClick={() => setSource('clone')}>
            <GitBranch size={16} />
            Clone from a URL
          </Button>
          <Button variant="secondary" aria-expanded={source === 'new'} onClick={() => setSource('new')}>
            <FilePlus size={16} />
            Start a new one
          </Button>
          <Button variant="secondary" aria-expanded={source === 'sample'} onClick={() => setSource('sample')}>
            <Boxes size={16} />
            Try a sample
          </Button>
        </div>

        {source === 'sample' && (
          <form
            aria-label="Sample project"
            className="flex w-full max-w-sm items-start gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void handleCreateSample()
            }}
          >
            <div className="flex-1"><ModelPicker value={sampleModel} onChange={setSampleModel} /></div>
            <Button type="submit" disabled={loading || sampleModel === ''}>Make it</Button>
            <Hint label="the sample">
              A new folder in your documents, with one task and a pipeline. The task goes through the Work board, the Schematic editor and the Packet analyzer, and the model you choose repairs a mistake in a circuit.
            </Hint>
          </form>
        )}
        {(source === 'clone' || source === 'new') && (
          <form
            className="flex w-full max-w-sm gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void (source === 'clone' ? handleCloneProject() : handleCreateNewProject())
            }}
          >
            <Input
              key={source}
              autoFocus
              value={source === 'clone' ? cloneUrl : newProjectName}
              onChange={(e) => (source === 'clone' ? setCloneUrl : setNewProjectName)(e.target.value)}
              placeholder={source === 'clone' ? 'https://github.com/owner/repo' : 'my-project'}
              aria-label={source === 'clone' ? 'Repository URL to clone' : 'New project name'}
              disabled={loading}
            />
            <Button type="submit" disabled={loading || !(source === 'clone' ? cloneUrl : newProjectName).trim()}>
              {source === 'clone' ? 'Clone' : 'Create'}
            </Button>
          </form>
        )}

        {projects.length > 0 && <ProjectPicker projects={projects} />}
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

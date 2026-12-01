import * as React from 'react'
import { Button } from '@components/ui/Button'
import { FolderOpen } from 'lucide-react'
import { ProjectSetupWizard, type WizardConfig } from '@components/ProjectSetupWizard'
import { useAppStore } from '@stores/appStore'

export function EmptyState(): React.JSX.Element {
  const setProjects = useAppStore((s) => s.setProjects)
  const setActiveProjectId = useAppStore((s) => s.setActiveProjectId)

  const [pendingPath, setPendingPath] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function handleOpenProject(): Promise<void> {
    setError(null)
    setLoading(true)
    try {
      // Ask main process to show folder picker; if shopfloor.yaml already exists,
      // the project is registered and returned immediately.
      const project = await window.shopfloor.projects.openDialog()
      if (!project) return // user cancelled

      // Check if the returned project already has a shopfloor.yaml by seeing
      // whether the registration was immediate (we always get the path back).
      // If the directory was freshly picked and has no yaml, show the wizard.
      // We re-use the path embedded in the project object for the wizard step.
      setPendingPath(project.path)
      // Store the project so it shows in sidebar right away even before wizard
      setProjects(await window.shopfloor.projects.list())
      setActiveProjectId(project.id)
    } catch {
      setError('Could not open project. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function handleWizardComplete(config: WizardConfig): Promise<void> {
    if (!pendingPath) return
    setError(null)
    setLoading(true)
    try {
      await window.shopfloor.projects.createYaml(pendingPath, config)
      const updated = await window.shopfloor.projects.list()
      setProjects(updated)
    } catch {
      setError('Failed to create shopfloor.yaml. Please try again.')
    } finally {
      setPendingPath(null)
      setLoading(false)
    }
  }

  function handleWizardCancel(): void {
    setPendingPath(null)
  }

  return (
    <>
      <div
        data-testid="empty-state"
        className="flex h-full flex-col items-center justify-center gap-4 text-text"
      >
        <FolderOpen size={48} className="text-text-muted" />
        <h2 className="text-xl font-semibold">No projects registered yet</h2>
        <p className="text-text-muted">
          Register a project folder to get started with Shopfloor.
        </p>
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
      </div>

      {pendingPath && (
        <ProjectSetupWizard
          open
          projectPath={pendingPath}
          onComplete={(config) => void handleWizardComplete(config)}
          onCancel={handleWizardCancel}
        />
      )}
    </>
  )
}

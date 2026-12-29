import * as React from 'react'
import { Outlet, useNavigate, useParams } from 'react-router-dom'
import { Button } from './ui/Button'
import { Dialog, DialogContent } from './ui/Dialog'
import { TopBar } from './TopBar'
import { ProjectBar } from './ProjectBar'
import { CommandPalette } from './CommandPalette'
import { useAppStore } from '@stores/appStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'
import { useHubStore } from '@stores/hubStore'
import type { Project, Task } from '@shared/ipc-types'

/** How often AppShell re-polls the Hub aggregation for the Hub count, while
 *  mounted (i.e. always — AppShell is the layout route). Not tied to any
 *  single page's lifecycle, since the badge must stay live even when the
 *  developer is on an unrelated page. 30s: frequent enough to feel live for
 *  a count badge, far cheaper than ProjectTasks.tsx's 2s run-status poll. */
const HUB_POLL_INTERVAL_MS = 30000

function LeaveChallengeConfirm(): React.JSX.Element | null {
  const pending = useChallengeGuardStore((s) => s.pendingAction)
  const confirmLeave = useChallengeGuardStore((s) => s.confirmLeave)
  const cancelLeave = useChallengeGuardStore((s) => s.cancelLeave)

  if (pending === null) return null

  return (
    <Dialog open onOpenChange={(open) => !open && cancelLeave()}>
      <DialogContent
        size="sm"
        title="Leave without finishing?"
        description="Your challenge progress will be lost. Dismiss the challenge instead to keep it for later."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={cancelLeave}>
              Stay
            </Button>
            <Button variant="destructive" size="sm" onClick={confirmLeave}>
              Leave anyway
            </Button>
          </>
        }
      />
    </Dialog>
  )
}

export function AppShell(): React.JSX.Element {
  const navigate = useNavigate()
  const params = useParams<{ id?: string }>()

  const { persistedTheme, projects, commandPaletteOpen, setTheme, setCommandPaletteOpen, initialize } =
    useAppStore()

  const hubCount = useHubStore((s) => s.items.length)
  const refreshHub = useHubStore((s) => s.refresh)

  const activeProjectId = params.id ?? null

  // Keep the Hub aggregation (and its Hub count) fresh for as long as the
  // app is open, not just while the Hub page itself is mounted — the badge
  // is always visible in the bar. Hub.tsx triggers its own immediate
  // refresh on mount too, so opening Hub doesn't wait up to the poll
  // interval for fresh data.
  React.useEffect(() => {
    void refreshHub(projects)
    const timer = setInterval(() => void refreshHub(projects), HUB_POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [projects, refreshHub])

  // Initialize theme + projects from main process on mount
  React.useEffect(() => {
    initialize().catch(() => {
      // Initialization failed — keep defaults
    })
  }, [initialize])

  // Allow external callers (e.g. E2E tests) to trigger a project-list refresh
  // by dispatching a 'shopfloor:refresh-projects' event on the window.
  React.useEffect(() => {
    const handleRefresh = (): void => {
      void initialize()
    }
    window.addEventListener('shopfloor:refresh-projects', handleRefresh)
    return (): void => window.removeEventListener('shopfloor:refresh-projects', handleRefresh)
  }, [initialize])

  // Keyboard shortcut: Cmd+K / Ctrl+K
  React.useEffect(() => {
    function handleKeyDown(e: KeyboardEvent): void {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setCommandPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setCommandPaletteOpen])

  function handleThemeToggle(): void {
    const next = persistedTheme === 'light' ? 'dark' : persistedTheme === 'dark' ? 'system' : 'light'
    setTheme(next)
  }

  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)

  function handleCommandPaletteSelect(project: Project): void {
    guardNavigate(() => navigate(`/projects/${project.id}/tasks`))
  }

  const openProject = projects.find((p) => p.id === activeProjectId)
  const screens: Array<[string, string]> = [
    ['Hub', '/hub'],
    ['All boards', '/board'],
    ['Learn', '/learn'],
    ['Library', '/library'],
    ['Settings', '/settings'],
    ['Add project', '/empty'],
    ['New task', '/hub'],
    ...(openProject == null
      ? []
      : ['Tasks', 'Quests', 'Pipeline', 'Review', 'Code', 'Metrics', 'Evaluation'].map(
          (screen): [string, string] => [
            `${openProject.name}: ${screen === 'Quests' ? 'Board' : screen === 'Pipeline' ? 'Pipelines' : screen === 'Evaluation' ? 'Evaluate' : screen}`,
            `/projects/${openProject.id}/${screen.toLowerCase()}`
          ]
        ))
  ]
  // Read when the palette opens, so it lists the open project's tasks as they are now.
  const [tasks, setTasks] = React.useState<Task[]>([])
  React.useEffect(() => {
    setTasks([])
    if (!commandPaletteOpen || activeProjectId == null) return
    window.shopfloor.tasks
      .list(activeProjectId)
      .then(setTasks)
      .catch(() => {
        // The screens and projects are still there to choose from.
      })
  }, [commandPaletteOpen, activeProjectId])

  const commands = [
    ...screens,
    ...tasks.map((t): [string, string] => [`Task: ${t.title}`, `/projects/${t.projectId}/tasks?taskId=${t.id}`])
  ].map(([label, path]) => ({
    id: path,
    label,
    run: () => guardNavigate(() => navigate(path))
  }))

  function handleAddProject(): void {
    guardNavigate(() => navigate('/empty'))
  }

  function handleSettingsClick(): void {
    guardNavigate(() => navigate('/settings'))
  }

  return (
    <div data-testid="app-shell" className="flex h-full flex-col bg-bg">
      <TopBar
        hubCount={hubCount}
        persistedTheme={persistedTheme}
        onThemeToggle={handleThemeToggle}
        onAddProject={handleAddProject}
        onSettingsClick={handleSettingsClick}
      >
        {activeProjectId && <ProjectBar projectId={activeProjectId} />}
      </TopBar>
      <main className="min-h-0 flex-1 overflow-auto bg-bg text-text">
        <Outlet />
      </main>
      <CommandPalette
        commands={commands}
        projects={projects}
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onProjectSelect={handleCommandPaletteSelect}
      />
      <LeaveChallengeConfirm />
    </div>
  )
}

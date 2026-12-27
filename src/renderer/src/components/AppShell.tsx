import * as React from 'react'
import { Outlet, useNavigate, useParams } from 'react-router-dom'
import { AppRail } from './AppRail'
import { ProjectBar } from './ProjectBar'
import { CommandPalette } from './CommandPalette'
import { useAppStore } from '@stores/appStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'
import { useHubStore } from '@stores/hubStore'
import type { Project } from '@shared/ipc-types'

/** How often AppShell re-polls the Hub aggregation for the rail badge, while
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
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={{ background: 'rgba(0,0,0,0.5)', zIndex: 300 }}
    >
      <div
        className="rounded-lg p-5 max-w-sm"
        style={{ background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)' }}
      >
        <div className="text-sm font-semibold text-text mb-2">Leave without finishing?</div>
        <div className="text-xs text-text-muted mb-4">
          Your challenge progress will be lost. Dismiss the challenge instead to keep it for later.
        </div>
        <div className="flex justify-end gap-2">
          <button
            onClick={cancelLeave}
            className="text-xs font-medium px-3 py-1.5 rounded-md hover:bg-bg transition-colors"
            style={{ color: 'var(--color-text-muted)' }}
          >
            Stay
          </button>
          <button
            onClick={confirmLeave}
            className="text-xs font-semibold px-3 py-1.5 rounded-md"
            style={{ background: 'var(--color-error, #dc2626)', color: '#fff' }}
          >
            Leave anyway
          </button>
        </div>
      </div>
    </div>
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

  // Keep the Hub aggregation (and its rail badge) fresh for as long as the
  // app is open, not just while the Hub page itself is mounted — the badge
  // is always visible on the rail. Hub.tsx triggers its own immediate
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

  function handleAddProject(): void {
    guardNavigate(() => navigate('/projects/new'))
  }

  function handleSettingsClick(): void {
    guardNavigate(() => navigate('/settings'))
  }

  return (
    <div data-testid="app-shell" className="flex h-full bg-bg">
      <AppRail
        hubCount={hubCount}
        persistedTheme={persistedTheme}
        onThemeToggle={handleThemeToggle}
        onAddProject={handleAddProject}
        onSettingsClick={handleSettingsClick}
      />
      <div className="flex flex-1 flex-col overflow-hidden">
        {activeProjectId && <ProjectBar projectId={activeProjectId} />}
        <main className="flex-1 overflow-auto bg-bg text-text">
          <Outlet />
        </main>
      </div>
      <CommandPalette
        projects={projects}
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onProjectSelect={handleCommandPaletteSelect}
      />
      <LeaveChallengeConfirm />
    </div>
  )
}

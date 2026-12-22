import * as React from 'react'
import { Outlet, useNavigate, useParams } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { CommandPalette } from './CommandPalette'
import { useAppStore } from '@stores/appStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'
import type { Project } from '@shared/ipc-types'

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

function useWindowWidth(): number {
  const [width, setWidth] = React.useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  )

  React.useEffect(() => {
    function handleResize(): void {
      setWidth(window.innerWidth)
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  return width
}

export function AppShell(): React.JSX.Element {
  const navigate = useNavigate()
  const params = useParams<{ id?: string }>()

  const { theme, persistedTheme, projects, commandPaletteOpen, setTheme, setCommandPaletteOpen, initialize } =
    useAppStore()

  const windowWidth = useWindowWidth()
  const compact = windowWidth <= 1280

  const activeProjectId = params.id ?? null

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

  function handleProjectClick(project: Project): void {
    guardNavigate(() => navigate(`/projects/${project.id}/tasks`))
  }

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
      <Sidebar
        projects={projects}
        activeProjectId={activeProjectId}
        compact={compact}
        theme={theme}
        persistedTheme={persistedTheme}
        onThemeToggle={handleThemeToggle}
        onProjectClick={handleProjectClick}
        onAddProject={handleAddProject}
        onSettingsClick={handleSettingsClick}
      />
      <main
        className="flex-1 overflow-auto bg-bg text-text"
      >
        <Outlet />
      </main>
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

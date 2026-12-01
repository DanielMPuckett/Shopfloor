import * as React from 'react'
import { Outlet, useNavigate, useParams } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { CommandPalette } from './CommandPalette'
import { useAppStore } from '@stores/appStore'
import type { Project } from '@shared/ipc-types'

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

  function handleProjectClick(project: Project): void {
    navigate(`/projects/${project.id}/tasks`)
  }

  function handleCommandPaletteSelect(project: Project): void {
    navigate(`/projects/${project.id}/tasks`)
  }

  function handleAddProject(): void {
    navigate('/projects/new')
  }

  function handleSettingsClick(): void {
    navigate('/settings')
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
    </div>
  )
}

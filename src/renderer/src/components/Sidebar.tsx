import * as React from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import { FolderOpen, Moon, Sun, Monitor, ChevronRight, Plus, Settings, LineChart, Skull } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@renderer/lib/utils'
import type { Project } from '@shared/ipc-types'
import type { Theme, PersistedTheme } from '@stores/appStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'

function XPFooter(): React.JSX.Element | null {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  const [xp, setXp] = React.useState<number | null>(null)

  React.useEffect(() => {
    window.shopfloor.mastery.getXp().then(setXp).catch(() => {})
    const unsub = window.shopfloor.mastery.onChallengeReady(({ challengeId }) => {
      navigate(`/mastery/challenge/${challengeId}`)
    })
    return unsub
  }, [navigate])

  if (xp === null || xp === 0) return null

  return (
    <div className="px-2 py-1">
      <button
        onClick={() => guardNavigate(() => navigate('/mastery'))}
        className="w-full text-left px-2 py-1.5 rounded-md hover:bg-bg-raised transition-colors"
      >
        <span className="text-xs" style={{ color: 'var(--color-text-faint)' }}>
          ⚡ {xp.toLocaleString()} XP
        </span>
      </button>
    </div>
  )
}

export interface SidebarProps {
  projects: Project[]
  activeProjectId: string | null
  compact: boolean
  theme: Theme
  persistedTheme: PersistedTheme
  onThemeToggle: () => void
  onProjectClick: (project: Project) => void
  onAddProject?: () => void
  onSettingsClick?: () => void
}

// ---------------------------------------------------------------------------
// Quest indicator — Variant A: Text + Fill Bar
// ---------------------------------------------------------------------------

function QuestIndicator({ project }: { project: Project }): React.JSX.Element | null {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  const [activeCount, setActiveCount] = React.useState(0)
  const [fillPct, setFillPct] = React.useState(0)

  React.useEffect(() => {
    window.shopfloor.quests.list(project.path, project.id).then((quests) => {
      const active = quests.filter((q) => q.status === 'active')
      setActiveCount(active.length)
      // Fill bar: completedAt present = done proxy; use cleared quests as succeeded count
      const total = quests.filter((q) => q.status !== 'backlog').length
      const cleared = quests.filter((q) => q.status === 'cleared').length
      setFillPct(total > 0 ? (cleared / total) * 100 : 0)
    }).catch(() => {
      // Quests not available — hide indicator
    })
  }, [project.id, project.path])

  if (activeCount === 0) return null

  return (
    <button
      onClick={() => guardNavigate(() => navigate(`/projects/${project.id}/quests`))}
      className="w-full text-left px-3 py-2 hover:bg-bg-raised transition-colors rounded-sm"
    >
      <div className="text-[10px] font-bold tracking-widest text-text-faint mb-1">
        PRODUCTION ORDERS
      </div>
      <div className="text-xs font-medium text-text mb-1.5 truncate">
        ⚔ {activeCount} Active Quest{activeCount !== 1 ? 's' : ''}
      </div>
      <div className="h-[3px] rounded-full overflow-hidden" style={{ background: 'var(--color-border)' }}>
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${fillPct}%`, background: 'var(--color-accent)' }}
        />
      </div>
    </button>
  )
}

function GradeHistoryLink({ projectId }: { projectId: string }): React.JSX.Element {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)

  return (
    <button
      onClick={() => guardNavigate(() => navigate(`/projects/${projectId}/improvement`))}
      className="flex items-center gap-2 w-full text-left px-3 py-1.5 text-xs text-text-muted hover:text-text hover:bg-bg-raised transition-colors rounded-sm"
    >
      <LineChart size={13} className="shrink-0" />
      Grade History
    </button>
  )
}

function BossFightsLink({ projectId }: { projectId: string }): React.JSX.Element {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)

  return (
    <button
      onClick={() => guardNavigate(() => navigate(`/projects/${projectId}/bosses`))}
      className="flex items-center gap-2 w-full text-left px-3 py-1.5 text-xs text-text-muted hover:text-text hover:bg-bg-raised transition-colors rounded-sm"
    >
      <Skull size={13} className="shrink-0" />
      Boss Fights
    </button>
  )
}

interface ProjectItemProps {
  project: Project
  isActive: boolean
  compact: boolean
  onClick: () => void
}

function ProjectItem({ project, isActive, compact, onClick }: ProjectItemProps): React.JSX.Element {
  // Generate a stable slug for the data-testid: lowercase, spaces → hyphens
  const slug = project.name.toLowerCase().replace(/\s+/g, '-')

  const button = (
    <button
      data-testid={`sidebar-project-${slug}`}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-md px-2 py-2 text-sm font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2',
        isActive
          ? 'text-accent bg-accent-subtle'
          : 'text-text-muted hover:text-text hover:bg-bg-raised',
        compact && 'justify-center px-0'
      )}
      aria-label={compact ? project.name : undefined}
      aria-current={isActive ? 'page' : undefined}
    >
      <FolderOpen
        size={16}
        className={cn('shrink-0', isActive ? 'text-accent' : '')}
      />
      {!compact && (
        <span className="truncate">{project.name}</span>
      )}
    </button>
  )

  if (compact) {
    return (
      <Tooltip.Root>
        <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side="right"
            sideOffset={8}
            className={cn(
              'z-50 rounded-md px-3 py-1.5 text-xs font-medium shadow-md',
              'bg-text text-bg',
              'animate-in fade-in-0 zoom-in-95'
            )}
          >
            {project.name}
            <Tooltip.Arrow className="fill-text" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    )
  }

  return button
}

function themeIcon(persistedTheme: PersistedTheme, size: number): React.JSX.Element {
  if (persistedTheme === 'dark') return <Moon size={size} className="shrink-0" />
  if (persistedTheme === 'light') return <Sun size={size} className="shrink-0" />
  return <Monitor size={size} className="shrink-0" />
}

function themeLabel(persistedTheme: PersistedTheme): string {
  if (persistedTheme === 'dark') return 'Dark mode'
  if (persistedTheme === 'light') return 'Light mode'
  return 'System theme'
}

export function Sidebar({
  projects,
  activeProjectId,
  compact,
  theme: _theme,
  persistedTheme,
  onThemeToggle,
  onProjectClick,
  onAddProject,
  onSettingsClick
}: SidebarProps): React.JSX.Element {
  const sidebarWidth = compact ? '56px' : '240px'

  const themeToggleButton = (
    <button
      onClick={onThemeToggle}
      className={cn(
        'flex items-center gap-3 rounded-md px-2 py-2 text-sm font-medium transition-colors w-full',
        'text-text-muted hover:text-text hover:bg-bg-raised',
        'focus-visible:outline-none focus-visible:ring-2',
        compact && 'justify-center px-0'
      )}
      aria-label={`Theme: ${themeLabel(persistedTheme)}. Click to cycle.`}
    >
      {themeIcon(persistedTheme, 16)}
      {!compact && <span>{themeLabel(persistedTheme)}</span>}
    </button>
  )

  return (
    <Tooltip.Provider delayDuration={300}>
      <aside
        data-testid="sidebar"
        role="navigation"
        aria-label="Projects"
        style={{
          width: sidebarWidth,
          minWidth: sidebarWidth,
          backgroundColor: 'var(--color-bg-subtle)',
          borderRight: '1px solid var(--color-border)',
          transition: 'width 200ms ease, min-width 200ms ease'
        }}
        className="flex flex-col h-full overflow-hidden"
      >
        {/* Header */}
        <div
          className={cn(
            'flex items-center px-3 py-4 border-b',
            compact && 'justify-center px-0'
          )}
          style={{ borderColor: 'var(--color-border)' }}
        >
          {!compact && (
            <span
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--color-text-muted)' }}
            >
              Projects
            </span>
          )}
          {compact && (
            <ChevronRight size={14} style={{ color: 'var(--color-text-muted)' }} />
          )}
        </div>

        {/* Quest indicator + grade history link — shown for active project when sidebar is expanded */}
        {!compact && activeProjectId && (() => {
          const activeProject = projects.find((p) => p.id === activeProjectId)
          return activeProject ? (
            <div className="px-1 py-1 border-b" style={{ borderColor: 'var(--color-border)' }}>
              <QuestIndicator project={activeProject} />
              <BossFightsLink projectId={activeProject.id} />
              <GradeHistoryLink projectId={activeProject.id} />
            </div>
          ) : null
        })()}

        {/* Projects list */}
        <nav
          className="flex-1 overflow-y-auto py-2 px-2"
          aria-label="Project list"
        >
          {projects.length === 0 ? (
            !compact && (
              <p
                className="px-2 py-4 text-xs text-center"
                style={{ color: 'var(--color-text-muted)' }}
              >
                No projects yet
              </p>
            )
          ) : (
            <ul role="list" className="space-y-0.5">
              {projects.map((project) => (
                <li key={project.id}>
                  <ProjectItem
                    project={project}
                    isActive={project.id === activeProjectId}
                    compact={compact}
                    onClick={() => onProjectClick(project)}
                  />
                </li>
              ))}
            </ul>
          )}
        </nav>

        {/* Footer */}
        <div
          className="px-2 py-3 border-t space-y-0.5"
          style={{ borderColor: 'var(--color-border)' }}
        >
          {/* Add Project */}
          {onAddProject && (
            compact ? (
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <button
                    onClick={onAddProject}
                    className={cn(
                      'flex items-center gap-3 rounded-md px-2 py-2 text-sm font-medium transition-colors w-full justify-center',
                      'text-text-muted hover:text-text hover:bg-bg-raised',
                      'focus-visible:outline-none focus-visible:ring-2'
                    )}
                    aria-label="Add project"
                  >
                    <Plus size={16} className="shrink-0" />
                  </button>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content side="right" sideOffset={8} className={cn('z-50 rounded-md px-3 py-1.5 text-xs font-medium shadow-md', 'bg-text text-bg')}>
                    Add project
                    <Tooltip.Arrow className="fill-text" />
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            ) : (
              <button
                onClick={onAddProject}
                className={cn(
                  'flex items-center gap-3 rounded-md px-2 py-2 text-sm font-medium transition-colors w-full',
                  'text-text-muted hover:text-text hover:bg-bg-raised',
                  'focus-visible:outline-none focus-visible:ring-2'
                )}
              >
                <Plus size={16} className="shrink-0" />
                <span>Add project</span>
              </button>
            )
          )}

          {/* Settings */}
          {onSettingsClick && (
            compact ? (
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <button
                    onClick={onSettingsClick}
                    className={cn(
                      'flex items-center gap-3 rounded-md px-2 py-2 text-sm font-medium transition-colors w-full justify-center',
                      'text-text-muted hover:text-text hover:bg-bg-raised',
                      'focus-visible:outline-none focus-visible:ring-2'
                    )}
                    aria-label="Settings"
                  >
                    <Settings size={16} className="shrink-0" />
                  </button>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content side="right" sideOffset={8} className={cn('z-50 rounded-md px-3 py-1.5 text-xs font-medium shadow-md', 'bg-text text-bg')}>
                    Settings
                    <Tooltip.Arrow className="fill-text" />
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            ) : (
              <button
                onClick={onSettingsClick}
                className={cn(
                  'flex items-center gap-3 rounded-md px-2 py-2 text-sm font-medium transition-colors w-full',
                  'text-text-muted hover:text-text hover:bg-bg-raised',
                  'focus-visible:outline-none focus-visible:ring-2'
                )}
              >
                <Settings size={16} className="shrink-0" />
                <span>Settings</span>
              </button>
            )
          )}

          {/* XP badge */}
          {!compact && <XPFooter />}

          {/* Theme Toggle */}
          {compact ? (
            <Tooltip.Root>
              <Tooltip.Trigger asChild>{themeToggleButton}</Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  side="right"
                  sideOffset={8}
                  className={cn(
                    'z-50 rounded-md px-3 py-1.5 text-xs font-medium shadow-md',
                    'bg-text text-bg'
                  )}
                >
                  {themeLabel(persistedTheme)}
                  <Tooltip.Arrow className="fill-text" />
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          ) : (
            themeToggleButton
          )}
        </div>
      </aside>
    </Tooltip.Provider>
  )
}

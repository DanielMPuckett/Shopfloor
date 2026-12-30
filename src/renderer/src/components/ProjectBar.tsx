import * as React from 'react'
import * as RadixDropdown from '@radix-ui/react-dropdown-menu'
import { useLocation, useNavigate } from 'react-router-dom'
import { FolderOpen, ChevronDown, Check, Settings } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useAppStore } from '@stores/appStore'

// ---------------------------------------------------------------------------
// ProjectBar: the open project's switcher and tabs, shown inside TopBar.
//
// Tab set began as Board / Pipelines / Review / Code in the M3-06 design — the
// existing Tasks page (project landing / Mission HUD) isn't one of these
// tabs; it's reached via the project switcher below (same destination the
// old Sidebar's project click used), matching pre-ticket behavior.
// ---------------------------------------------------------------------------

function ProjectSwitcher({ projectId, projectName }: { projectId: string; projectName: string }): React.JSX.Element {
  const navigate = useNavigate()
  const projects = useAppStore((s) => s.projects)

  return (
    <RadixDropdown.Root>
      <RadixDropdown.Trigger asChild>
        <button
          className="flex shrink-0 items-center gap-1.5 self-center rounded-md px-2 py-1.5 text-sm font-bold -outline-offset-2 transition-colors hover:bg-accent-subtle"
          style={{ color: 'var(--color-text)' }}
        >
          {projectName}
          <ChevronDown size={14} style={{ color: 'var(--color-text-muted)' }} />
        </button>
      </RadixDropdown.Trigger>
      <RadixDropdown.Portal>
        <RadixDropdown.Content
          align="start"
          sideOffset={6}
          className="z-50 min-w-[200px] overflow-hidden rounded-md border p-1 shadow-md"
          style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
        >
          {projects.map((p) => (
            <RadixDropdown.Item
              key={p.id}
              onSelect={() => navigate(`/projects/${p.id}/tasks`)}
              className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised focus:bg-bg-raised"
              style={{ color: 'var(--color-text)' }}
            >
              <span className="flex items-center gap-2 truncate">
                <FolderOpen size={14} /> {p.name}
              </span>
              {p.id === projectId && <Check size={14} style={{ color: 'var(--color-accent)' }} />}
            </RadixDropdown.Item>
          ))}
          <RadixDropdown.Separator className="my-1 h-px" style={{ background: 'var(--color-border)' }} />
          <RadixDropdown.Item
            onSelect={() => navigate(`/projects/${projectId}/settings`)}
            className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised focus:bg-bg-raised"
            style={{ color: 'var(--color-text)' }}
          >
            <Settings size={14} /> Project settings
          </RadixDropdown.Item>
        </RadixDropdown.Content>
      </RadixDropdown.Portal>
    </RadixDropdown.Root>
  )
}

function ProjectTab({
  label,
  active,
  onClick
}: {
  label: string
  active?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-full shrink-0 items-center border-b-[3px] border-transparent px-2.5 pt-[3px] text-sm font-semibold text-text-muted -outline-offset-2 transition-colors hover:text-text',
        active && 'border-text text-text'
      )}
    >
      {label}
    </button>
  )
}

export interface ProjectBarProps {
  projectId: string
}

export function ProjectBar({ projectId }: ProjectBarProps): React.JSX.Element | null {
  const navigate = useNavigate()
  const location = useLocation()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)

  if (!project) return null

  const isBoard = location.pathname.includes('/board')
  const isPipelines = location.pathname.includes('/pipeline')
  const isReview = location.pathname.includes('/review')
  const isCode = location.pathname.includes('/code')
  const isTools = location.pathname.includes('/tools')
  // Grade history is opened from Metrics.
  const isMetrics = location.pathname.includes('/metrics') || location.pathname.includes('/improvement')
  const isEvaluation = location.pathname.includes('/evaluation')

  const isTechDebt = location.pathname.includes('/tech-debt')

  function go(path: string): void {
    void navigate(path)
  }

  return (
    <nav
      data-testid="project-bar"
      aria-label={`${project.name} navigation`}
      className="flex min-w-0 items-stretch overflow-x-auto"
    >
      <span aria-hidden="true" className="self-center px-1 text-xl text-waiting">/</span>
      <ProjectSwitcher projectId={project.id} projectName={project.name} />
      <ProjectTab
        label="Board"
        active={isBoard}
        onClick={() => go(`/projects/${project.id}/board`)}
      />
      <ProjectTab
        label="Pipelines"
        active={isPipelines}
        onClick={() => go(`/projects/${project.id}/pipeline`)}
      />
      <ProjectTab
        label="Review"
        active={isReview}
        onClick={() => go(`/projects/${project.id}/review`)}
      />
      <ProjectTab
        label="Code"
        active={isCode}
        onClick={() => go(`/projects/${project.id}/code`)}
      />
      <ProjectTab
        label="Tools"
        active={isTools}
        onClick={() => go(`/projects/${project.id}/tools`)}
      />
      <ProjectTab
        label="Metrics"
        active={isMetrics}
        onClick={() => go(`/projects/${project.id}/metrics`)}
      />
      <ProjectTab
        label="Evaluate"
        active={isEvaluation}
        onClick={() => go(`/projects/${project.id}/evaluation`)}
      />
      <ProjectTab
        label="Tech debt"
        active={isTechDebt}
        onClick={() => go(`/projects/${project.id}/tech-debt`)}
      />
    </nav>
  )
}

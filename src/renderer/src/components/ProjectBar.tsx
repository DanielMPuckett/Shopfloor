import * as React from 'react'
import * as RadixDropdown from '@radix-ui/react-dropdown-menu'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  FolderOpen,
  ChevronDown,
  KanbanSquare,
  GitBranch,
  ClipboardCheck,
  Code2,
  Check,
  BarChart3,
  FlaskConical
} from 'lucide-react'
import { Badge } from '@components/ui/Badge'
import { useAppStore } from '@stores/appStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'

// ---------------------------------------------------------------------------
// ProjectBar — per-project, horizontal, labelled tab strip. Replaces the old
// Sidebar.tsx's always-visible project list with a per-project nav that only
// renders once a project is open (see AppShell.tsx). Structure copied from
// the approved design: src/stories/NavRestructure.stories.tsx.
//
// Tab set is Board / Pipelines / Review / Code per the M3-06 design — the
// existing Tasks page (project landing / Mission HUD) isn't one of these
// tabs; it's reached via the project switcher below (same destination the
// old Sidebar's project click used), matching pre-ticket behavior.
// ---------------------------------------------------------------------------

function ProjectSwitcher({ projectId, projectName }: { projectId: string; projectName: string }): React.JSX.Element {
  const navigate = useNavigate()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  const projects = useAppStore((s) => s.projects)

  return (
    <RadixDropdown.Root>
      <RadixDropdown.Trigger asChild>
        <button
          className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold transition-colors hover:bg-bg-raised focus-visible:outline-none focus-visible:ring-2"
          style={{ color: 'var(--color-text)' }}
        >
          <FolderOpen size={15} style={{ color: 'var(--color-accent)' }} />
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
              onSelect={() => guardNavigate(() => navigate(`/projects/${p.id}/tasks`))}
              className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
              style={{ color: 'var(--color-text)' }}
            >
              <span className="flex items-center gap-2 truncate">
                <FolderOpen size={14} /> {p.name}
              </span>
              {p.id === projectId && <Check size={14} style={{ color: 'var(--color-accent)' }} />}
            </RadixDropdown.Item>
          ))}
        </RadixDropdown.Content>
      </RadixDropdown.Portal>
    </RadixDropdown.Root>
  )
}

function ProjectTab({
  icon,
  label,
  active,
  soon,
  onClick
}: {
  icon: React.ReactNode
  label: string
  active?: boolean
  soon?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="relative flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2"
      style={{ color: active ? 'var(--color-text)' : 'var(--color-text-muted)' }}
    >
      {icon}
      {label}
      {soon && (
        <Badge variant="outline" size="sm" className="ml-0.5">
          Soon
        </Badge>
      )}
      {active && (
        <span
          className="absolute left-2 right-2 -bottom-[1px] h-[2px] rounded-full"
          style={{ background: 'var(--color-accent)' }}
        />
      )}
    </button>
  )
}

export interface ProjectBarProps {
  projectId: string
}

export function ProjectBar({ projectId }: ProjectBarProps): React.JSX.Element | null {
  const navigate = useNavigate()
  const location = useLocation()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)

  if (!project) return null

  const isBoard = location.pathname.includes('/quests')
  const isPipelines = location.pathname.includes('/pipeline')
  const isReview = location.pathname.includes('/review')
  const isCode = location.pathname.includes('/code')
  const isMetrics = location.pathname.includes('/metrics')
  const isEvaluation = location.pathname.includes('/evaluation')

  function go(path: string): void {
    guardNavigate(() => navigate(path))
  }

  return (
    <nav
      data-testid="project-bar"
      aria-label={`${project.name} navigation`}
      className="flex items-center gap-1 px-2"
      style={{
        height: 48,
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-bg)'
      }}
    >
      <ProjectSwitcher projectId={project.id} projectName={project.name} />
      <div className="mx-1 h-5 w-px" style={{ background: 'var(--color-border)' }} />
      <ProjectTab
        icon={<KanbanSquare size={15} />}
        label="Board"
        active={isBoard}
        onClick={() => go(`/projects/${project.id}/quests`)}
      />
      <ProjectTab
        icon={<GitBranch size={15} />}
        label="Pipelines"
        active={isPipelines}
        onClick={() => go(`/projects/${project.id}/pipeline`)}
      />
      <ProjectTab
        icon={<ClipboardCheck size={15} />}
        label="Review"
        active={isReview}
        onClick={() => go(`/projects/${project.id}/review`)}
      />
      <ProjectTab
        icon={<Code2 size={15} />}
        label="Code"
        active={isCode}
        onClick={() => go(`/projects/${project.id}/code`)}
      />
      <ProjectTab
        icon={<BarChart3 size={15} />}
        label="Metrics"
        active={isMetrics}
        onClick={() => go(`/projects/${project.id}/metrics`)}
      />
      <ProjectTab
        icon={<FlaskConical size={15} />}
        label="Evaluate"
        active={isEvaluation}
        onClick={() => go(`/projects/${project.id}/evaluation`)}
      />
    </nav>
  )
}

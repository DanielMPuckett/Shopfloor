/**
 * THROWAWAY DESIGN — not for production
 *
 * Ticket: M3-06 (nav restructure, design pass only)
 *
 * What this shows:
 * A two-tier chrome replacing the current flat Sidebar (Projects / Quests / Boss
 * Fights / Grade History / Mastery / XP / Library):
 *   1. AppRail — app-wide, vertical icon strip, far left edge. Always visible,
 *      regardless of whether a project is open. Holds: Shopfloor (home), Hub
 *      (badge = items needing you), Learn, and a "More" menu absorbing the
 *      current Sidebar footer (Add project, Settings, theme toggle, XP).
 *   2. ProjectBar — per-project, horizontal tab strip across the top of the
 *      content pane. Only rendered when a project is open. Holds: project
 *      switcher, then Board (renamed from Quests — QuestBoard.tsx content is
 *      untouched), Pipelines, Review, Code.
 *
 * Key decisions:
 * - Orientation is the scope signal: the app-wide rail is vertical and
 *   icon-only; the project bar is horizontal and text-labelled. Two different
 *   shapes read as two different scopes at a glance without needing a label
 *   like "App" / "Project" anywhere. This replaces the old single vertical
 *   Sidebar, which mixed project list + quest shortcuts + settings in one
 *   flat column.
 * - AppRail is icon-only at every width — no expanded/compact toggle like the
 *   old Sidebar. An icon rail is already minimal; adding a second responsive
 *   mode would reintroduce the flat-list ambiguity this redesign removes.
 * - "Coming soon" (Learn, Code) is handled at two levels, per DESIGN.md's "not
 *   hidden or broken" requirement:
 *     a) In the nav itself: a small outline Badge ("Soon") sits next to the
 *        label. The item is NOT disabled — full hover/focus/active states,
 *        real route, no dead link.
 *     b) At the destination: a centered placeholder reusing the exact shape
 *        of the existing empty-state pattern (big muted icon + heading + one
 *        line + a Badge stating the milestone), see EmptyState.tsx. No new
 *        placeholder shape was invented — this is "one shape per concept
 *        family" (DESIGN.md) applied to "pages that don't have content yet."
 * - No cards, no modal, no card-grid for the coming-soon treatment — a single
 *   centered block, consistent with DESIGN.md's "no cards or boxed containers;
 *   lines divide regions" rule.
 * - More menu absorbs Add project, Settings, theme toggle, and the XP footer
 *   exactly as they exist in Sidebar.tsx today — no new destinations invented,
 *   only relocated.
 *
 * Open questions for the implementing engineer:
 * - Should "Shopfloor" (home) and "Hub" be the same destination, or does Hub
 *   stay a distinct route from the bare "/" root? DESIGN.md lists them as two
 *   separate rail items ("Shopfloor (home), Hub with its count..."); this
 *   prototype treats Home as a logo-mark link back to "/" and Hub as a
 *   separate item with the badge, but the two could reasonably collapse into
 *   one if there's no meaningful difference in content.
 * - Confirm whether "Library" belongs in the More menu permanently, or only
 *   until it gets its own top-level slot later — DESIGN.md's nav list doesn't
 *   mention Library as top-level, so it's kept in More here, matching today.
 * - Badge count source for Hub ("needs you") isn't wired here — the prototype
 *   hardcodes a number. The real data source (cross-project aggregation of
 *   waiting-on-user tasks/reviews) needs an API Manager contract.
 * - Exact Milestone numbers in the "Soon" copy (Learn → Milestone 6, Code →
 *   Milestone 4) should be confirmed against the live roadmap before ship;
 *   hardcoded here from the handoff text.
 *
 * Variants to consider:
 * - A persistent "project switcher" could instead live in the AppRail (e.g.
 *   as a dropdown under Hub) rather than at the head of the ProjectBar, if
 *   the engineer finds the two-tier split confusing in practice. Prototype
 *   here keeps it in the ProjectBar since the switcher is inherently
 *   project-scoped, not app-wide.
 */

import * as React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import * as Tooltip from '@radix-ui/react-tooltip'
import * as RadixDropdown from '@radix-ui/react-dropdown-menu'
import {
  Home,
  LayoutGrid,
  GraduationCap,
  MoreHorizontal,
  KanbanSquare,
  GitBranch,
  ClipboardCheck,
  Code2,
  FolderOpen,
  ChevronDown,
  Settings,
  Plus,
  Library as LibraryIcon,
  Moon,
  Zap,
  Check
} from 'lucide-react'
import { Badge } from '@components/ui/Badge'

// ---------------------------------------------------------------------------
// Shared sample data
// ---------------------------------------------------------------------------

const sampleProjects = [
  { id: 'proj-1', name: 'Alpha Service' },
  { id: 'proj-2', name: 'Beta Frontend' },
  { id: 'proj-3', name: 'Gamma API' }
]

type AppRailItemId = 'home' | 'hub' | 'learn'
type ProjectTabId = 'board' | 'pipelines' | 'review' | 'code'

// ---------------------------------------------------------------------------
// AppRail — app-wide, vertical, icon-only
// ---------------------------------------------------------------------------

function RailButton({
  icon,
  label,
  active,
  soon,
  badgeCount,
  onClick
}: {
  icon: React.ReactNode
  label: string
  active?: boolean
  soon?: boolean
  badgeCount?: number
  onClick?: () => void
}): React.JSX.Element {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button
          onClick={onClick}
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          className="relative flex items-center justify-center w-10 h-10 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2"
          style={{
            color: active ? 'var(--color-accent)' : 'var(--color-text-muted)',
            backgroundColor: active ? 'var(--color-accent-subtle)' : 'transparent'
          }}
        >
          {icon}
          {typeof badgeCount === 'number' && badgeCount > 0 && (
            <span
              className="absolute -top-1 -right-1 flex items-center justify-center rounded-full text-[10px] font-semibold"
              style={{
                minWidth: 16,
                height: 16,
                padding: '0 3px',
                background: 'var(--color-warning, #d97706)',
                color: '#fff'
              }}
            >
              {badgeCount}
            </span>
          )}
          {soon && (
            <span
              className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full text-[8px] font-bold tracking-wide px-1"
              style={{
                background: 'var(--color-bg-subtle)',
                color: 'var(--color-text-faint)',
                border: '1px solid var(--color-border)'
              }}
            >
              SOON
            </span>
          )}
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="right"
          sideOffset={10}
          className="z-50 rounded-md px-2.5 py-1 text-xs font-medium shadow-md"
          style={{ background: 'var(--color-text)', color: 'var(--color-bg)' }}
        >
          {label}
          {soon ? ' — coming soon' : ''}
          <Tooltip.Arrow style={{ fill: 'var(--color-text)' }} />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function MoreMenu(): React.JSX.Element {
  return (
    <RadixDropdown.Root>
      <RadixDropdown.Trigger asChild>
        <button
          aria-label="More"
          className="flex items-center justify-center w-10 h-10 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2"
          style={{ color: 'var(--color-text-muted)' }}
        >
          <MoreHorizontal size={20} />
        </button>
      </RadixDropdown.Trigger>
      <RadixDropdown.Portal>
        <RadixDropdown.Content
          side="right"
          align="end"
          sideOffset={8}
          className="z-50 min-w-[200px] overflow-hidden rounded-md border p-1 shadow-md"
          style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
        >
          <div className="px-2 py-1.5 text-[10px] font-bold tracking-widest" style={{ color: 'var(--color-text-faint)' }}>
            LIBRARY
          </div>
          <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
            <LibraryIcon size={15} /> Library
          </RadixDropdown.Item>
          <div className="my-1 h-px" style={{ background: 'var(--color-border)' }} />
          <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
            <Plus size={15} /> Add project
          </RadixDropdown.Item>
          <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
            <Settings size={15} /> Settings
          </RadixDropdown.Item>
          <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
            <Moon size={15} /> Theme: Dark
          </RadixDropdown.Item>
          <div className="my-1 h-px" style={{ background: 'var(--color-border)' }} />
          <div className="flex items-center gap-2 px-2 py-1.5 text-xs" style={{ color: 'var(--color-text-faint)' }}>
            <Zap size={13} /> 1,240 XP
          </div>
        </RadixDropdown.Content>
      </RadixDropdown.Portal>
    </RadixDropdown.Root>
  )
}

function AppRail({
  active,
  hubCount = 0
}: {
  active: AppRailItemId
  hubCount?: number
}): React.JSX.Element {
  return (
    <Tooltip.Provider delayDuration={300}>
      <aside
        data-testid="app-rail"
        role="navigation"
        aria-label="Shopfloor"
        className="flex flex-col items-center h-full py-3 gap-1"
        style={{
          width: 56,
          minWidth: 56,
          backgroundColor: 'var(--color-bg-subtle)',
          borderRight: '1px solid var(--color-border)'
        }}
      >
        <RailButton icon={<Home size={18} />} label="Shopfloor" active={active === 'home'} />
        <div className="h-2" />
        <RailButton
          icon={<LayoutGrid size={18} />}
          label="Hub"
          active={active === 'hub'}
          badgeCount={hubCount}
        />
        <RailButton icon={<GraduationCap size={18} />} label="Learn" active={active === 'learn'} soon />

        <div className="flex-1" />

        <MoreMenu />
      </aside>
    </Tooltip.Provider>
  )
}

// ---------------------------------------------------------------------------
// ProjectBar — per-project, horizontal, labelled tabs
// ---------------------------------------------------------------------------

function ProjectSwitcher({ projectName }: { projectName: string }): React.JSX.Element {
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
          {sampleProjects.map((p) => (
            <RadixDropdown.Item
              key={p.id}
              className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
              style={{ color: 'var(--color-text)' }}
            >
              <span className="flex items-center gap-2">
                <FolderOpen size={14} /> {p.name}
              </span>
              {p.name === projectName && <Check size={14} style={{ color: 'var(--color-accent)' }} />}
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
  soon
}: {
  icon: React.ReactNode
  label: string
  active?: boolean
  soon?: boolean
}): React.JSX.Element {
  return (
    <button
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

function ProjectBar({
  projectName,
  active
}: {
  projectName: string
  active: ProjectTabId
}): React.JSX.Element {
  return (
    <nav
      data-testid="project-bar"
      aria-label={`${projectName} navigation`}
      className="flex items-center gap-1 px-2"
      style={{
        height: 48,
        borderBottom: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-bg)'
      }}
    >
      <ProjectSwitcher projectName={projectName} />
      <div className="mx-1 h-5 w-px" style={{ background: 'var(--color-border)' }} />
      <ProjectTab icon={<KanbanSquare size={15} />} label="Board" active={active === 'board'} />
      <ProjectTab icon={<GitBranch size={15} />} label="Pipelines" active={active === 'pipelines'} />
      <ProjectTab icon={<ClipboardCheck size={15} />} label="Review" active={active === 'review'} />
      <ProjectTab icon={<Code2 size={15} />} label="Code" active={active === 'code'} soon />
    </nav>
  )
}

// ---------------------------------------------------------------------------
// Coming-soon placeholder — one shape, reused for Learn and Code
// ---------------------------------------------------------------------------

function ComingSoonPanel({
  icon,
  title,
  milestone,
  blurb
}: {
  icon: React.ReactNode
  title: string
  milestone: string
  blurb: string
}): React.JSX.Element {
  return (
    <div
      data-testid={`coming-soon-${title.toLowerCase()}`}
      className="flex h-full flex-col items-center justify-center gap-3 text-center"
      style={{ color: 'var(--color-text)' }}
    >
      <div style={{ color: 'var(--color-text-faint)' }}>{icon}</div>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="text-sm max-w-sm" style={{ color: 'var(--color-text-muted)' }}>
        {blurb}
      </p>
      <Badge variant="outline" dot>
        {milestone}
      </Badge>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Full shell composition used by the combined stories
// ---------------------------------------------------------------------------

function Shell({
  railActive,
  hubCount,
  project,
  children
}: {
  railActive: AppRailItemId
  hubCount?: number
  project?: { name: string; tab: ProjectTabId }
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex h-screen" style={{ backgroundColor: 'var(--color-bg)' }}>
      <AppRail active={railActive} hubCount={hubCount} />
      <div className="flex flex-1 flex-col overflow-hidden">
        {project && <ProjectBar projectName={project.name} active={project.tab} />}
        <main className="flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Storybook config
// ---------------------------------------------------------------------------

const meta: Meta = {
  title: 'Exploration/NavRestructure (M3-06)',
  // An early exploration with its own colours. Hidden from the component list Claude reads.
  tags: ['!manifest'],
  parameters: { layout: 'fullscreen' }
}

export default meta
type Story = StoryObj

// 1. App-wide rail alone, Hub active with a "needs you" badge
export const AppRailAlone: Story = {
  name: '1. App rail — app-wide scope',
  render: () => (
    <Shell railActive="hub" hubCount={3}>
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
        Hub content (Needs-you list, live-run projects) — not part of this design pass
      </div>
    </Shell>
  )
}

// 2. Project bar alone, Board active — the renamed-not-rebuilt tab
export const ProjectBarBoard: Story = {
  name: '2. Project bar — Board (renamed from Quests)',
  render: () => (
    <Shell railActive="home" project={{ name: 'Alpha Service', tab: 'board' }}>
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
        QuestBoard.tsx kanban content, unchanged — only the label and nav position move
      </div>
    </Shell>
  )
}

// 3. Project bar, Pipelines active
export const ProjectBarPipelines: Story = {
  name: '3. Project bar — Pipelines',
  render: () => (
    <Shell railActive="home" project={{ name: 'Alpha Service', tab: 'pipelines' }}>
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
        Existing pipeline flowchart content
      </div>
    </Shell>
  )
}

// 4. Project bar, Review active — new, intentionally empty for this pass
export const ProjectBarReview: Story = {
  name: '4. Project bar — Review (empty, built later by M3-04/M3-09)',
  render: () => (
    <Shell railActive="home" project={{ name: 'Alpha Service', tab: 'review' }}>
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
        (intentionally blank — Review's real content is M3-04 / M3-09's job)
      </div>
    </Shell>
  )
}

// 5. Learn — app-wide coming-soon destination
export const LearnComingSoon: Story = {
  name: '5. Learn — coming soon (app-wide)',
  render: () => (
    <Shell railActive="learn" hubCount={3}>
      <ComingSoonPanel
        icon={<GraduationCap size={48} />}
        title="Learn"
        milestone="Planned — Milestone 6"
        blurb="Course list, drag-and-drop builder, and course player land in a later milestone."
      />
    </Shell>
  )
}

// 6. Code — project-scoped coming-soon destination
export const CodeComingSoon: Story = {
  name: '6. Code — coming soon (per-project)',
  render: () => (
    <Shell railActive="home" project={{ name: 'Alpha Service', tab: 'code' }}>
      <ComingSoonPanel
        icon={<Code2 size={48} />}
        title="Code"
        milestone="Planned — Milestone 4"
        blurb="File tree, editor, terminal, servers, preview, and CI land in a later milestone."
      />
    </Shell>
  )
}

// 7. More menu open — shows what the old Sidebar footer becomes
export const MoreMenuOpen: Story = {
  name: '7. More menu (absorbs old Sidebar footer)',
  render: () => (
    <div className="flex h-screen" style={{ backgroundColor: 'var(--color-bg)' }}>
      <Tooltip.Provider delayDuration={300}>
        <aside
          className="flex flex-col items-center h-full py-3 gap-1"
          style={{ width: 56, minWidth: 56, backgroundColor: 'var(--color-bg-subtle)', borderRight: '1px solid var(--color-border)' }}
        >
          <RailButton icon={<Home size={18} />} label="Shopfloor" />
          <div className="h-2" />
          <RailButton icon={<LayoutGrid size={18} />} label="Hub" badgeCount={3} />
          <RailButton icon={<GraduationCap size={18} />} label="Learn" soon />
          <div className="flex-1" />
          <RadixDropdown.Root defaultOpen>
            <RadixDropdown.Trigger asChild>
              <button
                aria-label="More"
                className="flex items-center justify-center w-10 h-10 rounded-md"
                style={{ color: 'var(--color-accent)', backgroundColor: 'var(--color-accent-subtle)' }}
              >
                <MoreHorizontal size={20} />
              </button>
            </RadixDropdown.Trigger>
            <RadixDropdown.Portal>
              <RadixDropdown.Content
                side="right"
                align="end"
                sideOffset={8}
                className="z-50 min-w-[200px] overflow-hidden rounded-md border p-1 shadow-md"
                style={{ backgroundColor: 'var(--color-bg)', borderColor: 'var(--color-border)' }}
              >
                <div className="px-2 py-1.5 text-[10px] font-bold tracking-widest" style={{ color: 'var(--color-text-faint)' }}>
                  LIBRARY
                </div>
                <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
                  <LibraryIcon size={15} /> Library
                </RadixDropdown.Item>
                <div className="my-1 h-px" style={{ background: 'var(--color-border)' }} />
                <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
                  <Plus size={15} /> Add project
                </RadixDropdown.Item>
                <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
                  <Settings size={15} /> Settings
                </RadixDropdown.Item>
                <RadixDropdown.Item className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised" style={{ color: 'var(--color-text)' }}>
                  <Moon size={15} /> Theme: Dark
                </RadixDropdown.Item>
                <div className="my-1 h-px" style={{ background: 'var(--color-border)' }} />
                <div className="flex items-center gap-2 px-2 py-1.5 text-xs" style={{ color: 'var(--color-text-faint)' }}>
                  <Zap size={13} /> 1,240 XP
                </div>
              </RadixDropdown.Content>
            </RadixDropdown.Portal>
          </RadixDropdown.Root>
        </aside>
      </Tooltip.Provider>
      <main className="flex-1 flex items-center justify-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
        Add project, Settings, theme toggle, and XP — relocated from Sidebar.tsx's footer, unchanged in behavior
      </main>
    </div>
  )
}

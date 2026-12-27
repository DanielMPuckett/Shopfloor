import * as React from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import * as RadixDropdown from '@radix-ui/react-dropdown-menu'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  Home,
  LayoutGrid,
  KanbanSquare,
  GraduationCap,
  MoreHorizontal,
  Settings,
  Plus,
  Library as LibraryIcon,
  Moon,
  Sun,
  Monitor,
  Zap
} from 'lucide-react'
import type { PersistedTheme } from '@stores/appStore'
import { useChallengeGuardStore } from '@stores/challengeGuardStore'

// ---------------------------------------------------------------------------
// AppRail — app-wide, vertical, icon-only nav rail. Replaces the old
// Sidebar.tsx's project-list column. Always visible regardless of whether a
// project is open (see M3-06 design: .context/implementations/ux-designer-m3-phase-a.md
// and src/stories/NavRestructure.stories.tsx — structure copied from there).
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
  onClick: () => void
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

/** XP readout shown inside the More menu — relocated verbatim from Sidebar.tsx's XPFooter. */
function MoreMenuXp(): React.JSX.Element | null {
  const [xp, setXp] = React.useState<number | null>(null)

  React.useEffect(() => {
    window.shopfloor.mastery.getXp().then(setXp).catch(() => {})
  }, [])

  if (xp === null || xp === 0) return null

  return (
    <div className="flex items-center gap-2 px-2 py-1.5 text-xs" style={{ color: 'var(--color-text-faint)' }}>
      <Zap size={13} /> {xp.toLocaleString()} XP
    </div>
  )
}

function MoreMenu({
  persistedTheme,
  onThemeToggle,
  onAddProject,
  onSettingsClick,
  onLibraryClick
}: {
  persistedTheme: PersistedTheme
  onThemeToggle: () => void
  onAddProject: () => void
  onSettingsClick: () => void
  onLibraryClick: () => void
}): React.JSX.Element {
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
          <RadixDropdown.Item
            onSelect={onLibraryClick}
            className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
            style={{ color: 'var(--color-text)' }}
          >
            <LibraryIcon size={15} /> Library
          </RadixDropdown.Item>
          <div className="my-1 h-px" style={{ background: 'var(--color-border)' }} />
          <RadixDropdown.Item
            onSelect={onAddProject}
            className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
            style={{ color: 'var(--color-text)' }}
          >
            <Plus size={15} /> Add project
          </RadixDropdown.Item>
          <RadixDropdown.Item
            onSelect={onSettingsClick}
            className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
            style={{ color: 'var(--color-text)' }}
          >
            <Settings size={15} /> Settings
          </RadixDropdown.Item>
          <RadixDropdown.Item
            onSelect={onThemeToggle}
            className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
            style={{ color: 'var(--color-text)' }}
          >
            {themeIcon(persistedTheme, 15)} {themeLabel(persistedTheme)}
          </RadixDropdown.Item>
          <div className="my-1 h-px" style={{ background: 'var(--color-border)' }} />
          <MoreMenuXp />
        </RadixDropdown.Content>
      </RadixDropdown.Portal>
    </RadixDropdown.Root>
  )
}

export interface AppRailProps {
  /** Count of cross-project "needs you" items — the hubStore aggregation's total, wired by AppShell.tsx (M3-07). */
  hubCount?: number
  persistedTheme: PersistedTheme
  onThemeToggle: () => void
  onAddProject: () => void
  onSettingsClick: () => void
}

export function AppRail({
  hubCount = 0,
  persistedTheme,
  onThemeToggle,
  onAddProject,
  onSettingsClick
}: AppRailProps): React.JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()
  const guardNavigate = useChallengeGuardStore((s) => s.guardNavigate)

  // Always-mounted listener so a ready mastery challenge is still surfaced
  // even while the More menu (which now hosts the XP readout) is closed —
  // relocated from Sidebar.tsx's XPFooter, which ran this unconditionally too.
  React.useEffect(() => {
    const unsub = window.shopfloor.mastery.onChallengeReady(({ challengeId }) => {
      navigate(`/mastery/challenge/${challengeId}`)
    })
    return unsub
  }, [navigate])

  const isHome = location.pathname === '/' || location.pathname === '/empty'
  const isHub = location.pathname.startsWith('/hub')
  const isBoard = location.pathname.startsWith('/board')
  const isLearn = location.pathname.startsWith('/learn')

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
        <RailButton
          icon={<Home size={18} />}
          label="Shopfloor"
          active={isHome}
          onClick={() => guardNavigate(() => navigate('/'))}
        />
        <div className="h-2" />
        <RailButton
          icon={<LayoutGrid size={18} />}
          label="Hub"
          active={isHub}
          badgeCount={hubCount}
          onClick={() => guardNavigate(() => navigate('/hub'))}
        />
        {/* Cross-project Board (M3-08) — app-wide, so it lives on the rail
            rather than inside a single project's ProjectBar. Placed next to
            Hub since Hub (M3-07) is the other cross-project destination. */}
        <RailButton
          icon={<KanbanSquare size={18} />}
          label="Board"
          active={isBoard}
          onClick={() => guardNavigate(() => navigate('/board'))}
        />
        <RailButton
          icon={<GraduationCap size={18} />}
          label="Learn"
          active={isLearn}
          soon
          onClick={() => guardNavigate(() => navigate('/learn'))}
        />

        <div className="flex-1" />

        <MoreMenu
          persistedTheme={persistedTheme}
          onThemeToggle={onThemeToggle}
          onAddProject={onAddProject}
          onSettingsClick={onSettingsClick}
          onLibraryClick={() => guardNavigate(() => navigate('/library'))}
        />
      </aside>
    </Tooltip.Provider>
  )
}

import { CircleHelp } from 'lucide-react'
import { HelpDialog } from './HelpDialog'
import * as React from 'react'
import * as RadixDropdown from '@radix-ui/react-dropdown-menu'
import { useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, Settings, Plus, Library as LibraryIcon, Moon, Sun, Monitor, Dumbbell } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { Badge } from './ui/Badge'
import { AVAILABLE_THEMES, type PersistedTheme } from '@stores/appStore'

// ---------------------------------------------------------------------------
// TopBar: the one navigation bar. Hub, All boards, Learn and More are app-wide;
// AppShell passes the open project's tabs in as children. See docs/DESIGN.md.
// ---------------------------------------------------------------------------

function BarLink({
  label,
  active,
  badgeCount,
  onClick
}: {
  label: string
  active?: boolean
  badgeCount?: number
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-full shrink-0 items-center gap-1.5 border-b-[3px] border-transparent px-2.5 pt-[3px] text-sm font-semibold text-text-muted -outline-offset-2 transition-colors hover:text-text',
        active && 'border-text text-text'
      )}
    >
      {label}
      {typeof badgeCount === 'number' && badgeCount > 0 && <span className="text-warning">{badgeCount}</span>}
    </button>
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

function useXp(): number {
  const [xp, setXp] = React.useState(0)
  React.useEffect(() => {
    window.shopfloor.exercises.getXp().then(setXp).catch(() => {})
  }, [])
  return xp
}

/** Only drawn while the menu is open, so the points are up to date. */
function ExercisesItem({ onSelect }: { onSelect: () => void }): React.JSX.Element {
  const xp = useXp()
  return (
    <RadixDropdown.Item
      onSelect={onSelect}
      className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
      style={{ color: 'var(--color-text)' }}
    >
      <Dumbbell size={15} /> Exercises
      {xp > 0 && <span className="ml-auto text-xs text-text-muted">{xp.toLocaleString()} XP</span>}
    </RadixDropdown.Item>
  )
}

function MoreMenu({
  persistedTheme,
  onThemeToggle,
  onAddProject,
  onSettingsClick,
  onLibraryClick,
  onExercisesClick
}: {
  persistedTheme: PersistedTheme
  onThemeToggle: () => void
  onAddProject: () => void
  onSettingsClick: () => void
  onLibraryClick: () => void
  onExercisesClick: () => void
}): React.JSX.Element {
  const [helpOpen, setHelpOpen] = React.useState(false)
  const trigger = React.useRef<HTMLButtonElement>(null)

  return (
    <>
    <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} returnFocusTo={trigger} />
    <RadixDropdown.Root>
      <RadixDropdown.Trigger asChild>
        <button ref={trigger} className="flex shrink-0 items-center gap-1 px-2.5 text-sm font-semibold text-text-muted transition-colors hover:text-text">
          More <ChevronDown size={14} />
        </button>
      </RadixDropdown.Trigger>
      <RadixDropdown.Portal>
        <RadixDropdown.Content
          align="end"
          sideOffset={4}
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
          <ExercisesItem onSelect={onExercisesClick} />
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
          {AVAILABLE_THEMES.length > 1 && (
            <RadixDropdown.Item
              onSelect={onThemeToggle}
              className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
              style={{ color: 'var(--color-text)' }}
            >
              {themeIcon(persistedTheme, 15)} {themeLabel(persistedTheme)}
            </RadixDropdown.Item>
          )}
          <RadixDropdown.Item
            onSelect={() => setHelpOpen(true)}
            className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-sm outline-none cursor-pointer hover:bg-bg-raised"
            style={{ color: 'var(--color-text)' }}
          >
            <CircleHelp size={15} /> Help
          </RadixDropdown.Item>
        </RadixDropdown.Content>
      </RadixDropdown.Portal>
    </RadixDropdown.Root>
    </>
  )
}

export interface TopBarProps {
  /** Count of cross-project "needs you" items, wired by AppShell from hubStore. */
  hubCount?: number
  persistedTheme: PersistedTheme
  onThemeToggle: () => void
  onAddProject: () => void
  onSettingsClick: () => void
  /** The open project's tabs. */
  children?: React.ReactNode
}

export function TopBar({
  hubCount = 0,
  persistedTheme,
  onThemeToggle,
  onAddProject,
  onSettingsClick,
  children
}: TopBarProps): React.JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()

  const go = (path: string) => (): void => void navigate(path)

  return (
    <header
      data-testid="top-bar"
      className="flex min-h-[52px] shrink-0 flex-wrap items-stretch gap-x-1 border-b border-border bg-bg-subtle px-5"
    >
      <nav aria-label="Shopfloor" className="flex h-[52px] items-stretch">
        <button
          onClick={go('/')}
          aria-label="Shopfloor home"
          aria-current={location.pathname === '/' || location.pathname === '/empty' ? 'page' : undefined}
          className="mr-3 shrink-0 self-center font-brand text-xl font-extrabold leading-none text-warning"
        >
          Shopfloor
        </button>
        <button onClick={go('/settings?section=about')} aria-label="This is a preview. See what works" className="mr-3 shrink-0 self-center">
          <Badge size="sm" variant="outline">Preview</Badge>
        </button>
        <BarLink label="Hub" active={location.pathname.startsWith('/hub')} badgeCount={hubCount} onClick={go('/hub')} />
        <BarLink label="All boards" active={location.pathname.startsWith('/board')} onClick={go('/board')} />
      </nav>
      {/* In a narrow window the project's tabs move to a row of their own */}
      <div className="flex h-[52px] min-w-0 items-stretch max-lg:order-last max-lg:h-11 max-lg:w-full max-lg:empty:hidden lg:flex-1">
        {children}
      </div>
      <div className="flex h-[52px] items-stretch max-lg:ml-auto">
        <BarLink label="Learn" active={location.pathname.startsWith('/learn')} onClick={go('/learn')} />
        <MoreMenu
          persistedTheme={persistedTheme}
          onThemeToggle={onThemeToggle}
          onAddProject={onAddProject}
          onSettingsClick={onSettingsClick}
          onLibraryClick={go('/library')}
          onExercisesClick={go('/exercises')}
        />
      </div>
    </header>
  )
}

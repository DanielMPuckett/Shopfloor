// M4-09: the actual Code screen — composes M4-04's TerminalPane, M4-05's
// CodeEditor, M4-07's PreviewPane and M4-08's LogsPane into one layout,
// reached via `ProjectCode.tsx` (project nav) or `RunCode.tsx` (a run/task
// context). Neither caller builds its own layout — both render this same
// component, parameterized differently (see those files' own comments for
// the worktree-vs-main-checkout scoping decision).
//
// Layout, per `docs/DESIGN.md`'s rules (no cards/boxed containers, lines
// divide regions, no modals): two columns, divided by a single border.
// Left column stacks `CodeEditor` above `TerminalPane` — `CodeEditor.tsx`'s
// own header comment says it's "sized to fill whatever space its caller
// gives it ... so an M4-09 caller can stack it above a reserved terminal
// strip", which is exactly what this does. Right column is a fixed-width
// side panel with a plain two-item tab strip (same segmented-button
// convention `FileEditorPane.tsx`'s Edit/Diff toggle already uses) choosing
// between `PreviewPane` and `LogsPane` — a side panel rather than a third
// stacked row so the terminal and the tree+editor both keep reasonable
// height on a normal window size.
import * as React from 'react'
import { Plus, X } from 'lucide-react'
import { CodeEditor } from './CodeEditor'
import { TerminalPane } from './TerminalPane'
import { PreviewPane } from './PreviewPane'
import { LogsPane } from './LogsPane'

export interface CodeScreenProps {
  /** Worktree path for a run-scoped Code screen, or the project's main
   *  checkout path for one opened from project nav — resolved by the
   *  caller (`ProjectCode.tsx` / `RunCode.tsx`), not here. */
  rootPath: string
  theme: 'light' | 'dark'
  /** Always the project's main checkout path, regardless of `rootPath` —
   *  `PreviewPane`'s `devServer:get-status` IPC is keyed by project, not by
   *  worktree (see `PreviewPane.tsx`'s own prop comment). */
  projectPath: string
  /** The run whose pipeline-run transcript `LogsPane` should show, or
   *  `null` when this Code screen isn't tied to any run (project nav). */
  runId: string | null
  /** The worktree session `PreviewPane`/`LogsPane` should scope their
   *  dev-server views to, or `null` when there is none (project nav, or a
   *  run that never created a worktree). */
  worktreeSessionId: string | null
  /** Shown in the terminal pane's header, e.g. "main" or a run id. */
  terminalLabel?: string
}

type SidePanel = 'preview' | 'logs'

// QA fix round: `interactive-session.ts` (M4-04) genuinely supports multiple
// independent PTY sessions, but this component only ever rendered one
// `TerminalPane`, with no way to open a second — "a developer can open
// multiple terminals" (M4-04's own AC) was never actually reachable in the
// integrated product. Each tab is just a fresh `<TerminalPane>` mount (every
// instance already opens its own independent session on mount, per M4-04's
// design) — no new multi-session logic needed on the main-process side.
interface TerminalTab {
  id: string
}

function TerminalTabStrip({
  tabs,
  activeId,
  onSelect,
  onAdd,
  onClose
}: {
  tabs: TerminalTab[]
  activeId: string | null
  onSelect: (id: string) => void
  onAdd: () => void
  onClose: (id: string) => void
}): React.JSX.Element {
  return (
    <div
      data-testid="terminal-tab-strip"
      className="flex items-center"
      style={{ borderBottom: '1px solid var(--color-border)', height: 28, flexShrink: 0 }}
    >
      {tabs.map((tab, idx) => (
        <div
          key={tab.id}
          data-testid={`terminal-tab-${tab.id}`}
          onClick={() => onSelect(tab.id)}
          className="flex items-center gap-1 px-2 text-xs"
          style={{
            height: '100%',
            cursor: 'pointer',
            borderRight: '1px solid var(--color-border)',
            background: tab.id === activeId ? 'var(--color-bg-raised)' : 'transparent',
            color: tab.id === activeId ? 'var(--color-text)' : 'var(--color-text-muted)'
          }}
        >
          <button type="button" aria-pressed={tab.id === activeId}>
            Terminal {idx + 1}
          </button>
          <button
            type="button"
            aria-label="Close terminal"
            onClick={(e) => {
              e.stopPropagation()
              onClose(tab.id)
            }}
            style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', display: 'flex' }}
          >
            <X size={10} />
          </button>
        </div>
      ))}
      <button
        type="button"
        data-testid="terminal-tab-add"
        aria-label="New terminal"
        onClick={onAdd}
        className="flex items-center px-2 text-xs"
        style={{ height: '100%', background: 'transparent', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}
      >
        <Plus size={12} />
      </button>
    </div>
  )
}

function SidePanelTab({
  label,
  active,
  onClick
}: {
  label: string
  active: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className="flex-1 px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2"
      style={{
        background: active ? 'var(--color-bg-raised)' : 'transparent',
        color: active ? 'var(--color-text)' : 'var(--color-text-muted)',
        border: 'none',
        cursor: 'pointer'
      }}
    >
      {label}
    </button>
  )
}

const TERMINAL_HEIGHT_PX = 240
const SIDE_PANEL_WIDTH_PX = 420

export function CodeScreen({
  rootPath,
  theme,
  projectPath,
  runId,
  worktreeSessionId,
  terminalLabel
}: CodeScreenProps): React.JSX.Element {
  const [sidePanel, setSidePanel] = React.useState<SidePanel>('preview')

  const [terminalTabs, setTerminalTabs] = React.useState<TerminalTab[]>(() => [{ id: crypto.randomUUID() }])
  const [activeTerminalId, setActiveTerminalId] = React.useState<string | null>(
    () => terminalTabs[0]?.id ?? null
  )

  const addTerminalTab = React.useCallback(() => {
    const id = crypto.randomUUID()
    setTerminalTabs((prev) => [...prev, { id }])
    setActiveTerminalId(id)
  }, [])

  const closeTerminalTab = React.useCallback(
    (id: string) => {
      setTerminalTabs((prev) => prev.filter((t) => t.id !== id))
      setActiveTerminalId((prevActive) => {
        if (prevActive !== id) return prevActive
        const remaining = terminalTabs.filter((t) => t.id !== id)
        return remaining[remaining.length - 1]?.id ?? null
      })
    },
    [terminalTabs]
  )

  return (
    <div data-testid="code-screen" className="flex h-full w-full" style={{ background: 'var(--color-bg)' }}>
      {/* Left column: file tree + editor, terminal strip below. */}
      <div
        className="flex min-w-0 flex-1 flex-col"
        style={{ borderRight: '1px solid var(--color-border)' }}
      >
        <CodeEditor rootPath={rootPath} theme={theme} />
        <div
          style={{
            height: TERMINAL_HEIGHT_PX,
            flexShrink: 0,
            borderTop: '1px solid var(--color-border)',
            display: 'flex',
            flexDirection: 'column'
          }}
        >
          <TerminalTabStrip
            tabs={terminalTabs}
            activeId={activeTerminalId}
            onSelect={setActiveTerminalId}
            onAdd={addTerminalTab}
            onClose={closeTerminalTab}
          />
          <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            {terminalTabs.length === 0 ? (
              <div
                className="flex h-full w-full items-center justify-center text-xs"
                style={{ color: 'var(--color-text-muted)' }}
              >
                No terminal open.
              </div>
            ) : (
              terminalTabs.map((tab, idx) => (
                // Every tab stays mounted (just hidden when inactive) rather
                // than mounting/unmounting on tab switch — each `TerminalPane`
                // opens its own PTY on mount and closes it on unmount, so
                // unmounting an inactive tab would kill its session instead
                // of just hiding it, defeating "multiple terminals" entirely.
                <div
                  key={tab.id}
                  data-testid={`terminal-pane-wrapper-${tab.id}`}
                  style={{ display: tab.id === activeTerminalId ? 'block' : 'none', height: '100%' }}
                >
                  <TerminalPane
                    cwd={rootPath}
                    label={terminalLabel ? `${terminalLabel} · Terminal ${idx + 1}` : `Terminal ${idx + 1}`}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Right column: Preview / Logs side panel. */}
      <div className="flex flex-col" style={{ width: SIDE_PANEL_WIDTH_PX, flexShrink: 0 }}>
        <div className="flex" style={{ borderBottom: '1px solid var(--color-border)' }}>
          <SidePanelTab label="Preview" active={sidePanel === 'preview'} onClick={() => setSidePanel('preview')} />
          <SidePanelTab label="Logs" active={sidePanel === 'logs'} onClick={() => setSidePanel('logs')} />
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          {sidePanel === 'preview' ? (
            <PreviewPane projectPath={projectPath} worktreeSessionId={worktreeSessionId} />
          ) : (
            <LogsPane runId={runId} worktreeSessionId={worktreeSessionId} />
          )}
        </div>
      </div>
    </div>
  )
}

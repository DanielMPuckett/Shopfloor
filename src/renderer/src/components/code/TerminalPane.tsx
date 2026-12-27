import * as React from 'react'

// ---------------------------------------------------------------------------
// M4-04: a working interactive terminal, usable standalone (the full Code
// pane integration — route, tabs alongside editor/preview/logs — is M4-09).
//
// No terminal-rendering dependency (e.g. xterm.js) exists in this repo today
// (checked package.json's dependencies). This component is therefore a
// plain-text fallback: a scrollback buffer rendered as monospace text (ANSI
// escape sequences stripped for readability, since there's no renderer for
// SGR color codes or cursor-positioning sequences) plus raw keystroke
// forwarding to the PTY, which is what actually makes it "interactive"
// rather than a line-buffered command box. This is good enough to open a
// shell, run commands, and see output, but it will not correctly render
// full-screen TUIs (vim, htop) or colored output. **Flagging per the
// handoff**: a real xterm.js integration (it renders the PTY's raw output
// directly, cursor positioning and color included) is the right fix and
// should be a follow-up ticket — don't let this fallback become permanent.
// ---------------------------------------------------------------------------

export interface TerminalPaneProps {
  /** Worktree path for a run-scoped terminal, or the project's main checkout
   *  path for one opened from project nav — the caller decides which; this
   *  component just spawns its PTY there. */
  cwd: string
  /** Optional label shown in the pane header (e.g. a run id or "main"). */
  label?: string
  onExit?: (exitCode: number | null) => void
}

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\x1b[=>]/g

function stripAnsiForDisplay(input: string): string {
  return input.replace(ANSI_PATTERN, '')
}

/** Average monospace cell size at the font-size this pane renders at —
 *  used only to approximate cols/rows for the PTY's own resize call (no
 *  xterm.js `fit` addon available to measure this precisely). */
const CHAR_WIDTH_PX = 7.2
const CHAR_HEIGHT_PX = 16

export function TerminalPane({ cwd, label, onExit }: TerminalPaneProps): React.JSX.Element {
  const [sessionId, setSessionId] = React.useState<string | null>(null)
  const [lines, setLines] = React.useState('')
  const [exited, setExited] = React.useState(false)
  const scrollRef = React.useRef<HTMLPreElement>(null)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const sessionIdRef = React.useRef<string | null>(null)

  // Open this terminal's own independent PTY on mount, close only this one
  // on unmount — never touches any other terminal's session.
  React.useEffect(() => {
    let cancelled = false

    void window.shopfloor.terminal.open(cwd).then(({ sessionId: id }) => {
      if (cancelled) {
        void window.shopfloor.terminal.close(id)
        return
      }
      sessionIdRef.current = id
      setSessionId(id)
    })

    return () => {
      cancelled = true
      if (sessionIdRef.current != null) {
        void window.shopfloor.terminal.close(sessionIdRef.current)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd])

  React.useEffect(() => {
    const unsubData = window.shopfloor.terminal.onData((event) => {
      if (event.sessionId !== sessionIdRef.current) return
      setLines((prev) => prev + stripAnsiForDisplay(event.data))
    })
    const unsubExit = window.shopfloor.terminal.onExit((event) => {
      if (event.sessionId !== sessionIdRef.current) return
      setExited(true)
      onExit?.(event.exitCode)
    })
    return () => {
      unsubData()
      unsubExit()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-scroll to the latest output.
  React.useEffect(() => {
    const el = scrollRef.current
    if (el != null) el.scrollTop = el.scrollHeight
  }, [lines])

  // Approximate cols/rows from the pane's own pixel size whenever it
  // resizes, and tell the PTY — best-effort without a real fit addon.
  React.useEffect(() => {
    const container = containerRef.current
    if (container == null || sessionId == null) return

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry == null) return
      const cols = Math.max(20, Math.floor(entry.contentRect.width / CHAR_WIDTH_PX))
      const rows = Math.max(5, Math.floor(entry.contentRect.height / CHAR_HEIGHT_PX))
      void window.shopfloor.terminal.resize(sessionId, cols, rows)
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [sessionId])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (sessionId == null || exited) return

    let toSend: string | null = null

    if (e.key === 'Enter') toSend = '\r'
    else if (e.key === 'Backspace') toSend = '\x7f'
    else if (e.key === 'Tab') toSend = '\t'
    else if (e.key === 'ArrowUp') toSend = '\x1b[A'
    else if (e.key === 'ArrowDown') toSend = '\x1b[B'
    else if (e.key === 'ArrowRight') toSend = '\x1b[C'
    else if (e.key === 'ArrowLeft') toSend = '\x1b[D'
    else if (e.ctrlKey && e.key.length === 1 && /[a-z]/i.test(e.key)) {
      // Ctrl+<letter> → the corresponding control character (e.g. Ctrl+C -> \x03).
      toSend = String.fromCharCode(e.key.toUpperCase().charCodeAt(0) - 64)
    } else if (e.key.length === 1) {
      toSend = e.key
    }

    if (toSend != null) {
      e.preventDefault()
      void window.shopfloor.terminal.write(sessionId, toSend)
    }
  }

  return (
    <div
      ref={containerRef}
      data-testid="terminal-pane"
      className="flex h-full flex-col overflow-hidden rounded-md"
      style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg)' }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 text-xs"
        style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}
      >
        <span>{label ?? cwd}</span>
        {exited && <span style={{ color: 'var(--color-text-faint)' }}>process exited</span>}
      </div>
      <div
        role="textbox"
        aria-label={`Terminal${label ? `: ${label}` : ''}`}
        aria-multiline="true"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        className="flex-1 overflow-hidden outline-none"
      >
        <pre
          ref={scrollRef}
          className="h-full w-full overflow-auto whitespace-pre-wrap break-all px-3 py-2 text-xs"
          style={{ fontFamily: 'var(--font-mono, monospace)', color: 'var(--color-text)' }}
        >
          {lines || (sessionId == null ? 'Starting terminal…' : '')}
        </pre>
      </div>
    </div>
  )
}

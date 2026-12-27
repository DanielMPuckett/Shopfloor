// M4-08: two distinct log views for the Code pane, per the spec's explicit
// scope — (a) the existing pipeline-run session transcript and (b) a dev
// server's own stdout/stderr. These are never merged into one buffer: each
// gets its own state, its own scroll container, and its own empty state.
//
// (a) reuses the same data path `MissionHUD.tsx` already renders from —
// `RUN_MESSAGE`/`RUN_STEP_STARTED`/etc. events over the already-existing
// `run:*` IPC channels — rather than extracting a new shared hook (none
// existed to extract) or inventing a second message store. This component
// subscribes to those same channels independently, flattened into one
// chronological transcript instead of MissionHUD's per-step cards, since a
// flat transcript is what a "Logs" view needs and MissionHUD's gate/token
// UI is out of scope here.
//
// (b) is new: M4-06's dev-server process never piped its stdout/stderr
// anywhere before this ticket. See `src/main/worktree/dev-server.ts` for
// the capture + bounded-scrollback-buffer + watch/unwatch implementation
// this half subscribes to over `window.shopfloor.devServer`.
import * as React from 'react'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { AgentMessage, DevServerOutputEvent } from '@shared/ipc-types'

export interface LogsPaneProps {
  /** The current run whose pipeline-run transcript to show, or `null` when
   *  no run is associated with this Code pane (e.g. opened from project nav
   *  rather than a task/run). */
  runId: string | null
  /** The worktree session whose dev server's stdout/stderr to show, or
   *  `null` when no worktree (and therefore no dev server) applies. */
  worktreeSessionId: string | null
}

interface TranscriptLine {
  stepName: string
  content: string
  at: number
}

// ---------------------------------------------------------------------------
// Shared scrollable log section — each instance owns its own scroll position
// and content; nothing here is shared between the two sections.
// ---------------------------------------------------------------------------

function LogSection({
  title,
  lines,
  emptyMessage,
  testId
}: {
  title: string
  lines: string[]
  emptyMessage: string
  testId: string
}): React.JSX.Element {
  const scrollRef = React.useRef<HTMLPreElement>(null)

  React.useEffect(() => {
    const el = scrollRef.current
    if (el != null) el.scrollTop = el.scrollHeight
  }, [lines])

  return (
    <div
      data-testid={testId}
      className="flex h-full min-w-0 flex-1 flex-col overflow-hidden rounded-md"
      style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg)' }}
    >
      <div
        className="px-3 py-1.5 text-xs font-semibold"
        style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}
      >
        {title}
      </div>
      <pre
        ref={scrollRef}
        className="h-full w-full flex-1 overflow-auto whitespace-pre-wrap break-all px-3 py-2 text-xs"
        style={{ fontFamily: 'var(--font-mono, monospace)', color: 'var(--color-text)', margin: 0 }}
      >
        {lines.length > 0 ? lines.join('') : emptyMessage}
      </pre>
    </div>
  )
}

// ---------------------------------------------------------------------------
// LogsPane
// ---------------------------------------------------------------------------

export function LogsPane({ runId, worktreeSessionId }: LogsPaneProps): React.JSX.Element {
  // ---- (a) pipeline-run transcript ---------------------------------------
  const [transcript, setTranscript] = React.useState<TranscriptLine[]>([])

  React.useEffect(() => {
    setTranscript([])
    if (runId === null) return
    const ipc = window.electron.ipcRenderer

    const cleanupStarted = ipc.on(IPC_CHANNELS.RUN_STEP_STARTED, (_e: unknown, payload: unknown) => {
      const p = payload as { runId?: string; stepName?: string }
      if (p.runId !== runId) return
      setTranscript((prev) => [
        ...prev,
        { stepName: p.stepName ?? '(unknown)', content: `\n--- ${p.stepName ?? '(unknown)'} started ---\n`, at: Date.now() }
      ])
    })

    const cleanupMessage = ipc.on(IPC_CHANNELS.RUN_MESSAGE, (_e: unknown, payload: unknown) => {
      const msg = payload as AgentMessage
      if (msg.runId !== runId) return
      setTranscript((prev) => [...prev, { stepName: msg.stepName, content: msg.content, at: Date.now() }])
    })

    const cleanupCompleted = ipc.on(IPC_CHANNELS.RUN_STEP_COMPLETED, (_e: unknown, payload: unknown) => {
      const p = payload as { runId?: string; stepName?: string; success?: boolean }
      if (p.runId !== runId) return
      const label = p.success !== false ? 'completed' : 'failed'
      setTranscript((prev) => [
        ...prev,
        { stepName: p.stepName ?? '(unknown)', content: `\n--- ${p.stepName ?? '(unknown)'} ${label} ---\n`, at: Date.now() }
      ])
    })

    const cleanupFailed = ipc.on(IPC_CHANNELS.RUN_FAILED, () => {
      setTranscript((prev) => [...prev, { stepName: '(run)', content: '\n--- run failed ---\n', at: Date.now() }])
    })

    const cleanupRunCompleted = ipc.on(IPC_CHANNELS.RUN_COMPLETED, () => {
      setTranscript((prev) => [...prev, { stepName: '(run)', content: '\n--- run completed ---\n', at: Date.now() }])
    })

    return () => {
      if (typeof cleanupStarted === 'function') cleanupStarted()
      if (typeof cleanupMessage === 'function') cleanupMessage()
      if (typeof cleanupCompleted === 'function') cleanupCompleted()
      if (typeof cleanupFailed === 'function') cleanupFailed()
      if (typeof cleanupRunCompleted === 'function') cleanupRunCompleted()
    }
  }, [runId])

  const transcriptLines = React.useMemo(
    () => transcript.map((l) => (l.content.startsWith('\n---') ? l.content : `[${l.stepName}] ${l.content}`)),
    [transcript]
  )

  // ---- (b) dev-server stdout/stderr --------------------------------------
  const [devServerChunks, setDevServerChunks] = React.useState<DevServerOutputEvent[]>([])

  React.useEffect(() => {
    setDevServerChunks([])
    if (worktreeSessionId === null) return
    let cancelled = false

    void window.shopfloor.devServer.getOutput(worktreeSessionId).then((backlog) => {
      if (!cancelled) setDevServerChunks(backlog)
    })

    void window.shopfloor.devServer.watch(worktreeSessionId)
    const unsubscribe = window.shopfloor.devServer.onData((event) => {
      if (event.worktreeSessionId !== worktreeSessionId) return
      setDevServerChunks((prev) => [...prev, event])
    })

    return () => {
      cancelled = true
      unsubscribe()
      void window.shopfloor.devServer.unwatch(worktreeSessionId)
    }
  }, [worktreeSessionId])

  const devServerLines = React.useMemo(
    () => devServerChunks.map((c) => (c.stream === 'stderr' ? `[stderr] ${c.data}` : c.data)),
    [devServerChunks]
  )

  // ---- layout: side-by-side, each independently scrollable ----------------
  return (
    <div data-testid="logs-pane" className="flex h-full w-full gap-3 p-2">
      <LogSection
        title="Pipeline Run"
        lines={transcriptLines}
        emptyMessage={runId === null ? 'No run selected.' : 'Waiting for output…'}
        testId="logs-pane-pipeline-run"
      />
      <LogSection
        title="Dev Server"
        lines={devServerLines}
        emptyMessage={worktreeSessionId === null ? 'No dev server running.' : 'Waiting for output…'}
        testId="logs-pane-dev-server"
      />
    </div>
  )
}

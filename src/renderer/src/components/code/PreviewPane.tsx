// M4-07: live preview for a worktree's dev server — an iframe pointed at
// `http://localhost:<port>` once `dev-server.ts` (M4-06) reports the process
// as actually `running`, plus an always-visible "open in external browser"
// button for the identical URL.
//
// Readiness: per the handoff, M4-06 already tracks "running" as soon as the
// spawned process has a pid — not an HTTP-level readiness probe for the
// port itself actually accepting connections yet. This component doesn't
// add that probe either (out of scope per the handoff's "don't over-build
// readiness detection speculatively"); it does, however, poll
// `devServer:get-status` on an interval rather than fetching once, since the
// dev server's status is a side effect of a process this component doesn't
// control the lifecycle of — it can go from "no session yet" to "starting"
// to "running" (or crash) at any time while this pane is open, with no
// existing push channel for status changes (only for `DEV_SERVER_DATA`
// stdout/stderr chunks). A short poll interval is the simplest way to reflect
// that without inventing a new "status changed" IPC event for one consumer.
//
// External-browser button: this codebase's existing convention for
// `shell.openExternal` is `src/main/index.ts`'s `setWindowOpenHandler`, which
// already intercepts every `window.open` call from the renderer, denies the
// in-app window, and opens the URL in the OS's default browser instead. So
// the button here is just `window.open(url, '_blank')` — no new IPC channel
// needed for this half.
import * as React from 'react'
import type { DevServerStatus } from '@shared/ipc-types'

export interface PreviewPaneProps {
  /** The project this worktree belongs to — `devServer:get-status` is keyed
   *  by project (per-project DB), same as the other per-project IPC in this
   *  file's neighborhood. */
  projectPath: string
  /** The worktree session whose dev server to preview, or `null` when no
   *  worktree (and therefore no dev server) applies. */
  worktreeSessionId: string | null
}

const POLL_INTERVAL_MS = 2000

export function PreviewPane({ projectPath, worktreeSessionId }: PreviewPaneProps): React.JSX.Element {
  const [status, setStatus] = React.useState<DevServerStatus | null>(null)
  // Distinguishes "haven't fetched yet" from "fetched, and there is none" —
  // both render `status === null`, but only the latter is the empty state.
  const [loaded, setLoaded] = React.useState(false)
  // QA fix round: `startDevServer`/`stopDevServer` (M4-06) were correct and
  // unit-tested but never reachable from the app — this is the actual
  // Start/Stop control that was missing. `hasStartScript` gates the Start
  // button up front (per-project, not per-worktree — `environment.start` is
  // a project-level shopfloor.yaml setting) so it isn't enabled for a
  // project that never configured a dev server at all. `busy` disables both
  // buttons mid-request so a second click can't race the first.
  const [hasStartScript, setHasStartScript] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    setHasStartScript(false)
    void window.shopfloor.devServer.hasStartScript(projectPath).then(setHasStartScript)
  }, [projectPath])

  React.useEffect(() => {
    setStatus(null)
    setLoaded(false)
    if (worktreeSessionId === null) return

    let cancelled = false

    const poll = (): void => {
      void window.shopfloor.devServer.getStatus(projectPath, worktreeSessionId).then((result) => {
        if (cancelled) return
        setStatus(result)
        setLoaded(true)
      })
    }

    poll()
    const interval = setInterval(poll, POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [projectPath, worktreeSessionId])

  const url = status != null ? `http://localhost:${status.port}` : null

  const openExternally = React.useCallback(() => {
    if (url != null) window.open(url, '_blank')
  }, [url])

  const startServer = React.useCallback(() => {
    if (worktreeSessionId === null) return
    setBusy(true)
    void window.shopfloor.devServer
      .start(projectPath, worktreeSessionId)
      .then(() => window.shopfloor.devServer.getStatus(projectPath, worktreeSessionId))
      .then(setStatus)
      .finally(() => setBusy(false))
  }, [projectPath, worktreeSessionId])

  const stopServer = React.useCallback(() => {
    if (worktreeSessionId === null) return
    setBusy(true)
    void window.shopfloor.devServer
      .stop(projectPath, worktreeSessionId)
      .then(() => window.shopfloor.devServer.getStatus(projectPath, worktreeSessionId))
      .then(setStatus)
      .finally(() => setBusy(false))
  }, [projectPath, worktreeSessionId])

  let body: React.JSX.Element
  if (worktreeSessionId === null) {
    body = (
      <EmptyState testId="preview-pane-empty" message="No worktree selected." />
    )
  } else if (!loaded) {
    body = <EmptyState testId="preview-pane-loading" message="Checking dev server status…" />
  } else if (status === null || !status.running) {
    body = (
      <EmptyState
        testId="preview-pane-not-running"
        message="No dev server running for this worktree. Configure environment.start in shopfloor.yaml to enable a live preview."
      />
    )
  } else {
    body = (
      <iframe
        data-testid="preview-pane-iframe"
        src={url ?? undefined}
        title="Live preview"
        className="h-full w-full flex-1 border-0"
        style={{ background: 'var(--color-bg)' }}
      />
    )
  }

  return (
    <div data-testid="preview-pane" className="flex h-full w-full flex-col gap-2 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
          {url ?? 'No preview URL yet'}
        </span>
        <div className="flex items-center gap-2">
          {status != null && status.running ? (
            <button
              type="button"
              data-testid="preview-pane-stop"
              onClick={stopServer}
              disabled={worktreeSessionId === null || busy}
              className="rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50"
              style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg)', color: 'var(--color-text)' }}
            >
              Stop dev server
            </button>
          ) : (
            <button
              type="button"
              data-testid="preview-pane-start"
              onClick={startServer}
              disabled={worktreeSessionId === null || busy || !hasStartScript}
              title={!hasStartScript ? 'Configure environment.start in shopfloor.yaml to enable a dev server.' : undefined}
              className="rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50"
              style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg)', color: 'var(--color-text)' }}
            >
              Start dev server
            </button>
          )}
          <button
            type="button"
            data-testid="preview-pane-open-external"
            onClick={openExternally}
            disabled={url === null}
            className="rounded-md px-2 py-1 text-xs font-medium disabled:opacity-50"
            style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg)', color: 'var(--color-text)' }}
          >
            Open in external browser
          </button>
        </div>
      </div>
      <div
        className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden rounded-md"
        style={{ border: '1px solid var(--color-border)' }}
      >
        {body}
      </div>
    </div>
  )
}

function EmptyState({ testId, message }: { testId: string; message: string }): React.JSX.Element {
  return (
    <div
      data-testid={testId}
      className="flex h-full w-full flex-1 items-center justify-center p-4 text-center text-sm"
      style={{ color: 'var(--color-text-muted)', background: 'var(--color-bg)' }}
    >
      {message}
    </div>
  )
}

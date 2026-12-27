import { spawn, type ChildProcess } from 'child_process'
import type Database from 'better-sqlite3'
import type { ShopfloorConfig } from '../../shared/pipeline-types'
import { assignPorts } from './port-assigner'

// ---------------------------------------------------------------------------
// Dev-server lifecycle (M4-06)
//
// `environment.start` (M4-01) is a long-running command — unlike `setup`/
// `teardown`, which run once and exit, a dev server keeps running until
// explicitly stopped. That means it needs a live, trackable `ChildProcess`
// (Node's `spawn`), not `execFileAsync` (which resolves on exit — for a
// server that never exits on its own, that promise would just hang the
// caller forever). This module owns that spawn/track/stop logic; `manager.ts`
// only wires the env vars in and composes `stopDevServer` into its own
// `cleanup()`.
//
// The live `ChildProcess`/pid only needs to survive within one Shopfloor
// process run — it's an in-memory handle, not something serialized to disk.
// The `dev_server_sessions` row is the durable, queryable record (status,
// port, pid-for-display) that survives a Shopfloor restart; it just can't be
// used to actually kill the process after a restart, since the live handle
// is gone. That's a known, accepted gap — see implementation summary.
//
// M4-08 adds stdout/stderr capture: `spawn` above has never overridden
// `stdio`, so `child.stdout`/`child.stderr` are live pipes from the moment
// the process starts — they just weren't read before now. Output is kept
// in a bounded in-memory scrollback buffer per worktree session (there's no
// existing buffer-size convention in this codebase to match — the M4-04
// terminal's own scrollback, the only other streamed-log component, is
// unbounded — so `MAX_OUTPUT_CHUNKS` below is an invented default) plus
// fanned out live to at most one subscriber per worktree session, mirroring
// `file-service.ts`'s `watchFile`/`unwatchFile` refcounted-single-callback
// pattern rather than `terminal/interactive-session.ts`'s per-session PTY
// model, since a dev server's own lifecycle is independent of whether a Logs
// pane happens to be open watching it.
// ---------------------------------------------------------------------------

const BASE_PORT = 4100
const PORT_NAME = 'dev'

const liveProcesses = new Map<string, ChildProcess>()

export type DevServerOutputStream = 'stdout' | 'stderr'

export interface DevServerOutputChunk {
  stream: DevServerOutputStream
  data: string
  at: number
}

/** Invented default (see module header) — generous enough for a long dev
 *  session's worth of typical build-tool chatter without growing unbounded. */
const MAX_OUTPUT_CHUNKS = 500

const outputBuffers = new Map<string, DevServerOutputChunk[]>()

interface OutputWatchEntry {
  emit: (chunk: DevServerOutputChunk) => void
  refCount: number
}
const outputWatches = new Map<string, OutputWatchEntry>()

function recordDevServerOutput(
  worktreeSessionId: string,
  stream: DevServerOutputStream,
  data: string
): void {
  const chunk: DevServerOutputChunk = { stream, data, at: Date.now() }
  let buf = outputBuffers.get(worktreeSessionId)
  if (buf == null) {
    buf = []
    outputBuffers.set(worktreeSessionId, buf)
  }
  buf.push(chunk)
  if (buf.length > MAX_OUTPUT_CHUNKS) buf.splice(0, buf.length - MAX_OUTPUT_CHUNKS)

  outputWatches.get(worktreeSessionId)?.emit(chunk)
}

/** Scrollback buffer for `worktreeSessionId`'s dev server, oldest first —
 *  lets a Logs pane opened after output has already started show everything
 *  still buffered, not only chunks that arrive after it watches. */
export function getDevServerOutputBuffer(worktreeSessionId: string): DevServerOutputChunk[] {
  return outputBuffers.get(worktreeSessionId) ?? []
}

/** Subscribes to live stdout/stderr chunks for `worktreeSessionId` as they
 *  arrive. Safe to call before the dev server has started or after it has
 *  stopped (simply receives nothing until/unless a new one starts).
 *  Refcounted like `file-service.ts`'s `watchFile` — a second `watch` call
 *  for the same session just bumps the refcount; only the first caller's
 *  `emit` is kept, matching that same existing convention. */
export function watchDevServerOutput(
  worktreeSessionId: string,
  emit: (chunk: DevServerOutputChunk) => void
): void {
  const existing = outputWatches.get(worktreeSessionId)
  if (existing != null) {
    existing.refCount++
    return
  }
  outputWatches.set(worktreeSessionId, { emit, refCount: 1 })
}

export function unwatchDevServerOutput(worktreeSessionId: string): void {
  const entry = outputWatches.get(worktreeSessionId)
  if (entry == null) return
  entry.refCount--
  if (entry.refCount <= 0) outputWatches.delete(worktreeSessionId)
}

export interface DevServerHandle {
  id: string
  worktreeSessionId: string
  port: number
  pid: number
}

export interface StartDevServerOptions {
  db: Database.Database
  worktreeSessionId: string
  worktreePath: string
  config: ShopfloorConfig
  /** The SHOPFLOOR_PORT_* + SHOPFLOOR_DB_PATH env vars createWorktree already built. */
  baseEnv: Record<string, string>
}

interface DevServerSessionRow {
  id: string
  worktree_session_id: string
  pid: number | null
  port_assignments: string
  status: string
  started_at: number | null
  stopped_at: number | null
}

/**
 * Starts the dev server declared by `config.environment.start` for the
 * current platform, in `worktreePath`, tracking it under `worktreeSessionId`.
 *
 * Returns `null` (no-op) if no start command is configured for this platform
 * — not every worktree runs a dev server, same as setup/teardown being
 * optional.
 */
export function startDevServer(opts: StartDevServerOptions): DevServerHandle | null {
  const { db, worktreeSessionId, worktreePath, config, baseEnv } = opts

  const startScript =
    process.platform === 'win32' ? config.environment?.start?.windows : config.environment?.start?.unix

  if (!startScript) return null

  // Isolate this dev server's port from any other *currently active* dev
  // server (across all worktrees) — reuses the same assignPorts mechanism
  // createWorktree uses for worktree-level ports, just with its own pool and
  // its own "how many are already active" count, since a dev server's port
  // isn't necessarily one of the worktree's `environment.ports`.
  const activeCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM dev_server_sessions WHERE stopped_at IS NULL`).get() as {
      cnt: number
    }
  ).cnt
  const portAssignments = assignPorts([PORT_NAME], BASE_PORT, activeCount)
  const port = portAssignments[PORT_NAME]

  const id = crypto.randomUUID()
  const now = Date.now()

  db.prepare(
    `INSERT INTO dev_server_sessions (id, worktree_session_id, pid, port_assignments, status, started_at)
     VALUES (?, ?, NULL, ?, 'starting', ?)`
  ).run(id, worktreeSessionId, JSON.stringify(portAssignments), now)

  const child = spawn(startScript, [], {
    cwd: worktreePath,
    env: {
      ...process.env,
      ...baseEnv,
      [`SHOPFLOOR_PORT_${PORT_NAME.toUpperCase()}`]: String(port)
    },
    shell: true
  })

  liveProcesses.set(worktreeSessionId, child)

  // Fresh start, fresh transcript — don't prepend a prior session's output
  // (e.g. from a restart) ahead of this one's. `child.stdout`/`stderr` are
  // optional-chained since the fake `ChildProcess` used in unit tests (a
  // plain `EventEmitter`) doesn't have them.
  outputBuffers.delete(worktreeSessionId)
  child.stdout?.on('data', (data: Buffer) => {
    recordDevServerOutput(worktreeSessionId, 'stdout', data.toString('utf8'))
  })
  child.stderr?.on('data', (data: Buffer) => {
    recordDevServerOutput(worktreeSessionId, 'stderr', data.toString('utf8'))
  })

  // `spawn` assigns a pid synchronously once the OS process exists, before
  // we know whether the command inside it will actually succeed (e.g. a
  // missing binary under `shell: true` still gets a pid for the shell, then
  // exits non-zero). Treating "has a pid" as "running" — rather than probing
  // the server's port/HTTP endpoint for readiness — matches this ticket's
  // scope: M4-06 stops at "running on a known port, and can be stopped,"
  // deferring any health/readiness check to the later live-preview ticket
  // (M4-07/M4-08) that actually needs to know when it's safe to load the
  // preview iframe.
  const status = child.pid ? 'running' : 'crashed'
  db.prepare(`UPDATE dev_server_sessions SET pid = ?, status = ? WHERE id = ?`).run(
    child.pid ?? null,
    status,
    id
  )

  const markCrashed = (): void => {
    liveProcesses.delete(worktreeSessionId)
    const row = db.prepare(`SELECT status FROM dev_server_sessions WHERE id = ?`).get(id) as
      | Pick<DevServerSessionRow, 'status'>
      | undefined
    // Don't overwrite a deliberate 'stopped' with 'crashed' — stopDevServer
    // may have already recorded the intentional stop before this 'exit'
    // handler runs (killing a process is async from the caller's point of
    // view).
    if (row && row.status !== 'stopped') {
      db.prepare(`UPDATE dev_server_sessions SET status = 'crashed', stopped_at = ? WHERE id = ?`).run(
        Date.now(),
        id
      )
    }
  }

  child.once('exit', markCrashed)
  child.once('error', markCrashed)

  return { id, worktreeSessionId, port, pid: child.pid ?? 0 }
}

/**
 * Stops the dev server tracked for `worktreeSessionId`, if any, and marks
 * its `dev_server_sessions` row(s) as stopped.
 *
 * Safe to call even when no dev server was ever started for this worktree
 * (no-op), and safe to call more than once (idempotent).
 */
export function stopDevServer(db: Database.Database, worktreeSessionId: string): void {
  const child = liveProcesses.get(worktreeSessionId)
  if (child) {
    liveProcesses.delete(worktreeSessionId)
    child.kill()
  }

  // Always reconcile the DB row too, even if there was no live handle to
  // kill (e.g. Shopfloor restarted since the dev server was started — see
  // the module-level note on the live-handle/DB-row split). We can't
  // actually terminate the OS process in that case, but the row shouldn't
  // keep claiming it's running once the worktree it belongs to is torn down.
  db.prepare(
    `UPDATE dev_server_sessions SET status = 'stopped', stopped_at = ? WHERE worktree_session_id = ? AND stopped_at IS NULL`
  ).run(Date.now(), worktreeSessionId)
}

/** Queryable handle: the current (most recent) dev-server session for a worktree, if any. */
export function getDevServerSession(
  db: Database.Database,
  worktreeSessionId: string
): DevServerHandle | null {
  const row = db
    .prepare(
      `SELECT * FROM dev_server_sessions WHERE worktree_session_id = ? ORDER BY started_at DESC LIMIT 1`
    )
    .get(worktreeSessionId) as DevServerSessionRow | undefined

  if (!row) return null

  const ports = JSON.parse(row.port_assignments) as Record<string, number>
  return {
    id: row.id,
    worktreeSessionId: row.worktree_session_id,
    port: ports[PORT_NAME],
    pid: row.pid ?? 0
  }
}

export interface DevServerStatusResult {
  port: number
  pid: number
  /** `true` only while the row's own `status` is `'running'` — unlike
   *  `getDevServerSession`'s `pid` field (which keeps the last-known pid
   *  around even after a stop/crash), this is what the live-preview pane
   *  (M4-07) needs to decide whether the iframe should load at all. */
  running: boolean
}

/**
 * Live-preview-facing status for a worktree's most recent dev-server
 * session: port, pid, and whether it's actually running right now (as
 * opposed to `getDevServerSession`'s handle, which doesn't expose `status`
 * and is meant for callers — like `manager.ts`'s `cleanup()` composition —
 * that already know the session is live). Returns `null` if no dev-server
 * session has ever been recorded for this worktree.
 */
export function getDevServerStatus(
  db: Database.Database,
  worktreeSessionId: string
): DevServerStatusResult | null {
  const row = db
    .prepare(
      `SELECT * FROM dev_server_sessions WHERE worktree_session_id = ? ORDER BY started_at DESC LIMIT 1`
    )
    .get(worktreeSessionId) as DevServerSessionRow | undefined

  if (!row) return null

  const ports = JSON.parse(row.port_assignments) as Record<string, number>
  return {
    port: ports[PORT_NAME],
    pid: row.pid ?? 0,
    running: row.status === 'running'
  }
}

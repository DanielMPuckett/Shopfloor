import { randomUUID } from 'crypto'
import { spawn as ptySpawn, type IPty } from 'node-pty'

// ---------------------------------------------------------------------------
// M4-04: an ongoing, bidirectional PTY session for the human developer's own
// in-app terminal.
//
// Deliberately separate from `src/main/providers/pty-utils.ts`'s
// `spawnPtyAndStream` — that function is a one-shot, output-only helper
// built for providers that drive a CLI non-interactively (write one upfront
// payload, stream output, kill on exhaustion). This module instead keeps a
// PTY alive indefinitely, accepts input at any time, and is tracked by a
// session id so the renderer can address a specific terminal.
//
// Each session is its own independent `node-pty` process — sessions never
// share a PTY. Closing one session only ever kills that session's own
// process; every other tracked session is untouched. This is a deliberate
// design choice (see the M4-04 handoff): separate PTY instances per terminal
// avoid the "which terminal does this input/output belong to" collision
// problem entirely, rather than requiring this module to manage it.
// ---------------------------------------------------------------------------

export interface OpenSessionOptions {
  cwd: string
  cols?: number
  rows?: number
  onData: (data: string) => void
  onExit: (exitCode: number | null) => void
}

interface Session {
  proc: IPty
  cwd: string
}

const sessions = new Map<string, Session>()

/** Matches `pty-utils.ts`'s own shell resolution intent (spawn a real shell,
 *  not a specific one-shot command) — node-pty's own conventions, picking
 *  the user's configured shell where the OS exposes one. */
function resolveShell(): { exe: string; args: string[] } {
  if (process.platform === 'win32') {
    return { exe: process.env.COMSPEC || 'cmd.exe', args: [] }
  }
  return { exe: process.env.SHELL || '/bin/bash', args: ['-l'] }
}

export function openSession(opts: OpenSessionOptions): string {
  const { cwd, cols, rows, onData, onExit } = opts
  const { exe, args } = resolveShell()
  const id = randomUUID()

  const proc = ptySpawn(exe, args, {
    name: 'xterm-color',
    cols: cols ?? 80,
    rows: rows ?? 24,
    cwd,
    env: process.env as Record<string, string>
  })

  sessions.set(id, { proc, cwd })

  proc.onData((data: string) => {
    onData(data)
  })

  proc.onExit(({ exitCode }: { exitCode: number }) => {
    sessions.delete(id)
    onExit(exitCode)
  })

  return id
}

export function writeToSession(sessionId: string, data: string): void {
  sessions.get(sessionId)?.proc.write(data)
}

export function resizeSession(sessionId: string, cols: number, rows: number): void {
  if (cols <= 0 || rows <= 0) return
  sessions.get(sessionId)?.proc.resize(cols, rows)
}

export function closeSession(sessionId: string): void {
  const session = sessions.get(sessionId)
  if (session == null) return
  sessions.delete(sessionId)
  try {
    session.proc.kill()
  } catch {
    // Already dead — nothing left to clean up.
  }
}

/** Called on app quit so no orphaned shell processes survive Shopfloor
 *  closing — every tracked session is killed, independently of the others. */
export function closeAllSessions(): void {
  for (const sessionId of Array.from(sessions.keys())) {
    closeSession(sessionId)
  }
}

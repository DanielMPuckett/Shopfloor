import { spawn, type ChildProcess, type SpawnOptions } from 'child_process'

/**
 * Starts a command so that `killTree` can later stop it and everything it
 * started: on macOS and Linux it leads its own process group.
 */
export function spawnTree(command: string, args: string[], options: SpawnOptions): ChildProcess {
  return spawn(command, args, { ...options, detached: process.platform !== 'win32' })
}

/**
 * Stops a process from `spawnTree` and everything it started. Killing only the
 * child isn't enough: with a shell in between, the real command keeps running.
 */
export function killTree(child: ChildProcess): void {
  if (child.pid == null) {
    child.kill()
  } else if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'])
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // The group has already exited.
    }
  }
}

/** Kills the tree when `signal` aborts, for as long as the child is running. */
export function killTreeOnAbort(child: ChildProcess, signal: AbortSignal | undefined): void {
  if (signal == null) return
  const kill = (): void => killTree(child)
  if (signal.aborted) kill()
  else {
    signal.addEventListener('abort', kill, { once: true })
    child.once('close', () => signal.removeEventListener('abort', kill))
  }
}

import { existsSync, realpathSync } from 'fs'
import { dirname, join, sep } from 'path'

const COPIES = join(sep, '.shopfloor', 'worktrees', sep)

/** The project that `cwd` is in, also from a run's copy, which is inside it. */
export function projectOf(cwd: string): string {
  const real = realpathSync.native(cwd)
  const copies = real.indexOf(COPIES)
  return copies !== -1 ? real.slice(0, copies) : withGit(real)
}

/** The run's copy of the project that `cwd` is in, or else the project itself. */
export function copyOf(cwd: string): string {
  const real = realpathSync.native(cwd)
  const copies = real.indexOf(COPIES)
  if (copies === -1) return withGit(real)
  const start = copies + COPIES.length
  const end = real.indexOf(sep, start)
  return end === -1 ? real : real.slice(0, end)
}

function withGit(folder: string): string {
  for (let path = folder; dirname(path) !== path; path = dirname(path)) if (existsSync(join(path, '.git'))) return path
  return folder
}

import { lstatSync, readlinkSync, realpathSync } from 'fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'path'

/**
 * Where `path` really points once links are followed, including for a file
 * that doesn't exist yet.
 */
function realTarget(path: string, linksLeft = 20): string {
  try {
    return realpathSync(path)
  } catch {
    // A link whose target doesn't exist yet: writing to it creates the target.
    let link: string | undefined
    try {
      if (lstatSync(path).isSymbolicLink()) link = readlinkSync(path)
    } catch {
      // Nothing is there at all.
    }
    if (link != null) {
      if (linksLeft === 0) throw new Error(`Too many links at ${path}`)
      return realTarget(resolve(dirname(path), link), linksLeft - 1)
    }
    const parent = dirname(path)
    return parent === path ? path : join(realTarget(parent, linksLeft), basename(path))
  }
}

/**
 * Resolves a path an agent named, relative to its copy of the project, and
 * returns undefined when it lies outside that copy or in its git data. Links
 * are followed first, so a link inside the copy can't lead out of it.
 */
export function resolveInside(root: string, path: string): string | undefined {
  const target = realTarget(resolve(root, path))
  const fromRoot = relative(realTarget(resolve(root)), target)
  if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return undefined
  // Shopfloor runs git here itself, so git's own files are not the agent's.
  // Compared without case: on macOS and Windows `.GIT` is the same file.
  if (fromRoot.split(sep)[0].toLowerCase() === '.git') return undefined
  return target
}

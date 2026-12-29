import { delimiter } from 'path'

/** The environment with folders added to its path, before or after the ones that are there. */
export function withPathFolders(
  env: NodeJS.ProcessEnv,
  { before, after }: { before?: string; after?: string },
  platform = process.platform
): NodeJS.ProcessEnv {
  const join = (path: string | undefined): string => [before, path, after].filter(Boolean).join(delimiter)
  if (platform !== 'win32') return { ...env, PATH: join(env.PATH) }
  // Windows ignores case in names, so it may be there as Path, as PATH, or as both.
  // Of names that differ only in case, Node.js passes on the first in this order.
  const isPath = (key: string): boolean => key.toUpperCase() === 'PATH'
  const [used] = Object.keys(env).filter(isPath).sort()
  const others = Object.entries(env).filter(([key]) => !isPath(key))
  return { ...Object.fromEntries(others), PATH: join(used != null ? env[used] : undefined) }
}

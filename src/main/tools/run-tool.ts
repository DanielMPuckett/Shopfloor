import { readFile } from 'fs/promises'
import type { PortItem } from '../../shared/pipeline-types'
import type { BuiltTool, ToolAction, ToolResult } from '../../shared/tools'
import { killTree, spawnTree } from '../process-tree'
import { shopfloorProgram } from './shopfloor-command'

export interface ToolRun {
  cwd: string
  signal?: AbortSignal
  /** Names the files with its items (see `createItemFiles`). */
  env: Record<string, string>
  /** What the action prints while it works. */
  onOutput?: (text: string) => void
}

/** How long an action may take to clean up after it was asked to stop. */
const STOPS_WITHIN_MS = 120_000

/**
 * Runs an action as a program of its own, as a pipeline step does, so that a
 * tool that takes long or breaks down doesn't take the app with it. Started
 * without a shell: no setting can be read as a command.
 */
export async function runTool(
  tool: BuiltTool,
  action: ToolAction,
  options: Record<string, unknown>,
  { cwd, signal, env, onOutput }: ToolRun
): Promise<{ result: ToolResult; items: PortItem[] } | { problem: string }> {
  const unknown = Object.keys(options).find((name) => !(action.options ?? []).some((o) => o.name === name))
  if (unknown != null) return { problem: `There is no setting "${unknown}".` }
  const { command, args, env: programEnv } = shopfloorProgram()
  const settings = Object.entries(options).flatMap(([name, value]) => (value === false || value == null ? [] : value === true ? [`--${name}`] : [`--${name}=${String(value)}`]))

  const child = spawnTree(command, [...args, 'tool', tool.id, action.id, '--json', ...settings], {
    cwd,
    env: { ...process.env, ...programEnv, ...env },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  })
  // Works on every system, and also when the app itself ends
  let timer: NodeJS.Timeout | undefined
  const stop = (): void => {
    if (child.connected) child.disconnect()
    timer = setTimeout(() => killTree(child), STOPS_WITHIN_MS)
  }
  if (signal?.aborted === true) stop()
  else signal?.addEventListener('abort', stop, { once: true })
  let printed = ''
  let errors = ''
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (printed += chunk))
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    onOutput?.(chunk)
    errors = (errors + chunk).slice(-4000)
  })
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject)
    // Not its 'close', which doesn't come after a line was ended from this side
    const read = Promise.all([child.stdout, child.stderr].map((stream) => new Promise((done) => stream?.once('close', done))))
    child.once('exit', (exitCode) => void read.then(() => resolve(exitCode)))
  }).finally(() => {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  })
  // Asked to stop, it may still have a result: what it did until then
  if (code !== 0 && code !== 1) signal?.throwIfAborted()
  const problem = code === 2 ? /^\{"problem":.*\}$/m.exec(printed)?.[0] : undefined
  if (problem != null) return JSON.parse(problem) as { problem: string }
  // Also when the program broke down before it could say anything
  if ((code !== 0 && code !== 1) || !printed.includes('{')) return { problem: errors.trim() || `${tool.name} stopped with code ${code ?? 'none'}.` }

  // The ones in the file, because more than one line may be printed
  const { items: _, ...result } = JSON.parse(printed.slice(printed.indexOf('{'))) as ToolResult & { items: PortItem[] }
  const ports = JSON.parse(await readFile(env['SHOPFLOOR_OUTPUT_ITEMS_PATH'], 'utf8')) as Record<string, PortItem[]>
  return { result, items: Object.values(ports).flat() }
}

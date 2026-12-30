import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, posix } from 'path'
import type { PortItem } from '../../shared/pipeline-types'
import { COMMAND_ENV, COMMAND_SECRETS, type RunSpaceRecord } from '../../shared/run-space'
import { findToolAction } from '../../shared/tools'
import { runTool, type ToolRun } from '../tools/run-tool'
import { readRecord } from './records'

export interface SpaceUse extends Pick<ToolRun, 'cwd' | 'signal' | 'onOutput'> {
  /** What the command reads from its input. */
  items?: PortItem[]
  env?: Record<string, string>
  /** What to keep out of its output and record, by the name to show instead. */
  secrets?: Record<string, string>
}

/** Does one thing with the run space as a program of its own, because it keeps one set of walls per process. */
export async function doInSpace(actionId: string, options: Record<string, unknown>, { items = [], env, secrets, ...run }: SpaceUse, runner = runTool): Promise<PortItem[]> {
  const found = findToolAction(`isolated-run-space/${actionId}`)
  if (found == null) throw new Error(`The Isolated run space can't do "${actionId}".`)
  const folder = await mkdtemp(join(tmpdir(), 'shopfloor-run-space-'))
  try {
    const [input, output] = ['input.json', 'output.json'].map((file) => join(folder, file))
    await writeFile(input, JSON.stringify(items))
    const done = await runner(found.tool, found.action, options, {
      ...run,
      env: { SHOPFLOOR_INPUT_ITEMS_PATH: input, SHOPFLOOR_OUTPUT_ITEMS_PATH: output, ...(env != null ? { [COMMAND_ENV]: JSON.stringify(env) } : {}), ...(secrets != null ? { [COMMAND_SECRETS]: JSON.stringify(secrets) } : {}) }
    })
    if ('problem' in done) throw new Error(done.problem)
    return done.items
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Runs a command with the project's limits. A stopped or failed command gives a record too. */
export async function commandInSpace(options: { command: string; reset?: boolean }, use: SpaceUse, runner?: typeof runTool): Promise<RunSpaceRecord> {
  const made = await doInSpace('run', options, use, runner)
  const evidence = made.find(({ type }) => type === 'evidence')?.value as { file: { path: string } }
  return readRecord(use.cwd, posix.basename(evidence.file.path, '.json'))
}

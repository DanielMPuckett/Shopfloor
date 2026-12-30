import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, posix } from 'path'
import type { RunSpaceEvent, RunSpaceStart, RunSpaceState } from '../../shared/run-space'
import type { PortItem } from '../../shared/pipeline-types'
import { findToolAction } from '../../shared/tools'
import { runTool } from '../tools/run-tool'
import { readLimits } from './limits'
import { listRecords, readRecord } from './records'
import { listSnapshots } from './snapshots'
import { spaceSystem } from './system'

// ---------------------------------------------------------------------------
// The run a person started on the screen, one for each project. It is a program
// of its own, as in a pipeline, and goes on when the person looks elsewhere.
// ---------------------------------------------------------------------------

const KEPT_OUTPUT = 200_000
/** Fast enough to look live, and slow enough for a command that prints without end. */
const SEND_EVERY_MS = 80

interface LiveRun {
  command: string
  output: string
  stop: AbortController
}

export class LiveRuns {
  private readonly runs = new Map<string, LiveRun>()

  private readonly problems = new Map<string, string>()

  constructor(private readonly send: (projectId: string, event: RunSpaceEvent) => void, private readonly useTool: typeof runTool = runTool) {}

  async state(projectId: string, cwd: string): Promise<RunSpaceState> {
    const [problem, runs, snapshots] = await Promise.all([(await spaceSystem()).problem(), listRecords(cwd), listSnapshots(cwd)])
    const run = this.runs.get(projectId)
    return {
      limits: readLimits(cwd),
      problem,
      canSetUp: problem != null && process.platform === 'win32',
      running: run != null ? { command: run.command, output: run.output } : null,
      notRun: this.problems.get(projectId) ?? null,
      runs,
      snapshots
    }
  }

  /** Only starts it. How it ended is sent, because the person can be on another page by then. */
  start(projectId: string, cwd: string, { command, reset, items }: RunSpaceStart): Promise<void> {
    if (this.runs.has(projectId)) throw new Error('A command is running already. Stop it first.')
    const run: LiveRun = { command, output: '', stop: new AbortController() }
    this.runs.set(projectId, run)
    this.problems.delete(projectId)
    let waiting = ''
    let timer: NodeJS.Timeout | undefined
    const flush = (): void => {
      timer = undefined
      if (waiting !== '') this.send(projectId, { type: 'output', text: waiting })
      waiting = ''
    }
    const onOutput = (text: string): void => {
      run.output = (run.output + text).slice(-KEPT_OUTPUT)
      waiting = (waiting + text).slice(-KEPT_OUTPUT)
      timer ??= setTimeout(flush, SEND_EVERY_MS)
    }
    const end = (event: RunSpaceEvent): void => {
      clearTimeout(timer)
      flush()
      this.runs.delete(projectId)
      this.send(projectId, event)
    }
    return this.use('run', { command, reset }, cwd, items, run.stop.signal, onOutput)
      .then((made) => {
        const evidence = made.find(({ type }) => type === 'evidence')?.value as { file: { path: string } }
        return readRecord(cwd, posix.basename(evidence.file.path, '.json'))
      })
      .then(
        (record) => end({ type: 'ended', record }),
        (err: unknown) => {
          const problem = err instanceof Error ? err.message : String(err)
          this.problems.set(projectId, problem)
          end({ type: 'not-run', problem })
        }
      )
  }

  stop(projectId: string): void {
    this.runs.get(projectId)?.stop.abort(new Error('The command was stopped.'))
  }

  async setUp(cwd: string): Promise<void> {
    await this.use('set-up', {}, cwd)
  }

  private async use(actionId: string, options: Record<string, unknown>, cwd: string, items: RunSpaceStart['items'] = [], signal?: AbortSignal, onOutput?: (text: string) => void): Promise<PortItem[]> {
    const found = findToolAction(`isolated-run-space/${actionId}`)
    if (found == null) throw new Error(`The Isolated run space can't do "${actionId}".`)
    const folder = await mkdtemp(join(tmpdir(), 'shopfloor-run-space-'))
    try {
      const [input, output] = ['input.json', 'output.json'].map((file) => join(folder, file))
      await writeFile(input, JSON.stringify(items))
      const done = await this.useTool(found.tool, found.action, options, { cwd, signal, onOutput, env: { SHOPFLOOR_INPUT_ITEMS_PATH: input, SHOPFLOOR_OUTPUT_ITEMS_PATH: output } })
      if ('problem' in done) throw new Error(done.problem)
      return done.items
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  }
}

import type { RunSpaceEvent, RunSpaceStart, RunSpaceState } from '../../shared/run-space'
import { runTool } from '../tools/run-tool'
import { readLimits } from './limits'
import { listRecords } from './records'
import { listSnapshots } from './snapshots'
import { spaceSystem } from './system'
import { commandInSpace, doInSpace } from './use'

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

  constructor(private readonly send: (projectId: string, event: RunSpaceEvent) => void, private readonly runner: typeof runTool = runTool) {}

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
    return commandInSpace({ command, reset }, { cwd, items, signal: run.stop.signal, onOutput }, this.runner)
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
    await doInSpace('set-up', {}, { cwd }, this.runner)
  }
}

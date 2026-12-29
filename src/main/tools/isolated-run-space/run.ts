import { randomBytes } from 'crypto'
import type { PortItem } from '../../../shared/pipeline-types'
import type { BlockedAttempt, RunSpaceLimits, RunSpaceResult } from '../../../shared/run-space'
import type { ToolMeasure } from '../../../shared/tools'
import { saveDataFile } from '../../data-files'
import { readLimits } from '../../run-space/limits'
import { runInSpace } from '../../run-space/run-space'
import { deleteSnapshot, restoreSnapshot, saveSnapshot } from '../../run-space/snapshots'
import type { RunToolAction } from '../actions'

/** Such as Ctrl+C. Otherwise the command would go on by itself. */
const ASKED_TO_STOP = ['SIGINT', 'SIGTERM'] as const

/** Runs a command with the project's limits, and passes on what it tried outside them. */
export const run: RunToolAction = async ({ items, options, cwd, onOutput }) => {
  const command = String(options['command'])
  const expected = Number(options['exit-code'] ?? 0)
  const limits = readLimits(cwd)
  const input = items.flatMap(({ type, value }) => (type === 'text' ? [String(value)] : [])).join('\n')
  const before = options['reset'] === true ? `Before a run, ${randomBytes(4).toString('hex')}` : null
  if (before != null) await saveSnapshot({ cwd, limits }, before)
  const stopped = new AbortController()
  const stop = (): void => stopped.abort(new Error('The command was stopped.'))
  for (const ask of ASKED_TO_STOP) process.once(ask, stop)
  const began = new Date()
  let passed = false
  let result: RunSpaceResult
  try {
    result = await runInSpace({ command, limits, cwd, input, signal: stopped.signal, onOutput: (text) => onOutput?.(text) })
    passed = result.stoppedBy == null && result.exitCode === expected && result.blocked.length === 0
  } finally {
    for (const ask of ASKED_TO_STOP) process.off(ask, stop)
    if (before != null) {
      if (!passed) await restoreSnapshot({ cwd, limits }, before)
      await deleteSnapshot(cwd, before)
    }
  }

  const { exitCode, stoppedBy, blocked, moreBlocked, gaps, seconds, peakMemoryMb } = result
  const endedWell = stoppedBy == null && exitCode === expected
  const tried = blocked.length + moreBlocked
  const measures: ToolMeasure[] = [
    { name: 'Exit code', value: exitCode ?? 'none', ok: endedWell },
    { name: 'Blocked attempts', value: tried, ok: tried === 0 },
    ...blocked.slice(0, 20).map((attempt) => ({ name: attempt.target, value: whatHappened(attempt), ok: false })),
    { name: 'Seconds', value: seconds, ...(stoppedBy === 'time' ? { ok: false } : {}) },
    { name: 'Most memory, in MB', value: peakMemoryMb, ...(stoppedBy === 'memory' ? { ok: false } : {}) },
    ...gaps.map((gap) => ({ name: 'Not covered on this system', value: gap }))
  ]
  const end = {
    memory: `Stopped, because it used more than ${limits.memory_mb} MB`,
    time: `Stopped after ${limits.minutes} ${limits.minutes === 1 ? 'minute' : 'minutes'}`
  }
  const summary = `${stoppedBy != null ? end[stoppedBy] : `Ended with code ${exitCode ?? 'none'}`}. ${tried === 0 ? 'It tried nothing outside its limits' : `Attempts blocked: ${tried}`}${before != null && !passed ? '. All its changes to files are undone.' : ''}`
  return { passed, summary, measures, items: await recordOf(command, limits, result, began, cwd) }
}

const whatHappened = ({ detail, program, times }: BlockedAttempt): string => `${detail}${program != null ? `, by ${program}` : ''}${times > 1 ? `, ${times} times` : ''}`

/** The same record twice: to read, and as a file whose hash shows that nobody changed it. */
async function recordOf(command: string, limits: RunSpaceLimits, result: RunSpaceResult, began: Date, cwd: string): Promise<PortItem[]> {
  const at = began.toISOString()
  // Written only now that the command has ended, and to a folder that no run space can change
  const file = await saveDataFile(cwd, `run-spaces/${at.replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}.json`, JSON.stringify({ command, limits, startedAt: at, ...result }, null, 2), 'application/json')
  const lines = result.blocked.map((attempt) => ({ text: `Blocked ${attempt.target}: ${whatHappened(attempt)}`, at: attempt.at, level: 'warning', source: attempt.program ?? 'unknown program' }))
  const more = result.moreBlocked > 0 ? [{ text: `And ${result.moreBlocked} more`, level: 'warning' }] : []
  return [
    { type: 'log', value: { name: 'Blocked in the run space', lines: [...lines, ...more] } },
    { type: 'evidence', value: { name: 'Record of the run space', source: 'Isolated run space', at, file, note: command } }
  ]
}

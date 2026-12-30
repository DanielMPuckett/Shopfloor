import { randomBytes } from 'crypto'
import type { PortItem } from '../../../shared/pipeline-types'
import { COMMAND_ENV, COMMAND_SECRETS, howItEnded, type RunSpaceLimits, type RunSpaceResult } from '../../../shared/run-space'
import type { ToolMeasure } from '../../../shared/tools'
import { saveDataFile } from '../../data-files'
import { readLimits } from '../../run-space/limits'
import { runInSpace } from '../../run-space/run-space'
import { deleteSnapshot, restoreSnapshot, saveSnapshot } from '../../run-space/snapshots'
import { RECORDS, recordItems, whatHappened } from '../../run-space/records'
import { Mask } from '../../vault/mask'
import type { RunToolAction } from '../actions'

/** Ctrl+C, or the app that started this and ended its line to it. Otherwise the command would go on by itself. */
const ASKED_TO_STOP = ['SIGINT', 'SIGTERM', 'disconnect']
/** How much of what a command prints is kept, from the end. */
const KEPT_OUTPUT = 200_000

/** Runs a command with the project's limits, and passes on what it tried outside them. */
export const run: RunToolAction = async ({ items, options, cwd, onOutput }) => {
  const command = String(options['command'])
  const expected = Number(options['exit-code'] ?? 0)
  const limits = readLimits(cwd)
  const input = items.flatMap(({ type, value }) => (type === 'text' ? [String(value)] : [])).join('\n')
  const env = JSON.parse(process.env[COMMAND_ENV] ?? '{}') as Record<string, string>
  const mask = new Mask(JSON.parse(process.env[COMMAND_SECRETS] ?? '{}') as Record<string, string>)
  const before = options['reset'] === true ? `Before a run, ${randomBytes(4).toString('hex')}` : null
  if (before != null) await saveSnapshot({ cwd, limits }, before)
  const stopped = new AbortController()
  const stop = (): void => stopped.abort(new Error('The command was stopped.'))
  let output = ''
  const pieces = mask.inPieces()
  const print = (text: string): void => {
    if (text === '') return
    onOutput?.(text)
    output = (output + text).slice(-KEPT_OUTPUT)
  }
  for (const ask of ASKED_TO_STOP) process.once(ask, stop)
  const began = new Date()
  let passed = false
  let result: RunSpaceResult
  try {
    result = await runInSpace({ command, limits, cwd, env, input, signal: stopped.signal, onOutput: (text) => print(pieces.add(text)) })
    print(pieces.end())
    result = mask.all(result)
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
  const summary = `${howItEnded(result, limits)}${before != null && !passed ? '. All its changes to files are undone.' : ''}`
  return { passed, summary, measures, items: await recordOf(command, limits, { ...result, passed, output }, began, cwd) }
}

/** Written only now that the command has ended, and to a folder that no run space can change. */
async function recordOf(command: string, limits: RunSpaceLimits, result: RunSpaceResult & { passed: boolean; output: string }, began: Date, cwd: string): Promise<PortItem[]> {
  const at = began.toISOString()
  const saved = { command, limits, startedAt: at, ...result }
  return recordItems(saved, await saveDataFile(cwd, `${RECORDS}/${at.replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}.json`, JSON.stringify(saved, null, 2), 'application/json'))
}

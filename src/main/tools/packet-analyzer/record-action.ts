import { basename } from 'path'
import { finish } from '../../../shared/capture/session'
import { duration, times } from '../../../shared/capture/troubles'
import type { RunToolAction } from '../actions'
import { ToolInputError } from '../input-error'
import { captureItem } from './files'
import { openCaptureFile } from './open-file'
import { networkCards, record } from './record'

const ASKED_TO_STOP = ['SIGINT', 'SIGTERM', 'disconnect']

/** Records for a while, and passes the capture on. It passes when there was any traffic. */
export const recordAction: RunToolAction = async ({ cwd, options, items, onOutput }) => {
  const card = options['card'] != null ? String(options['card']) : networkCards()[0]?.id
  if (card == null) throw new ToolInputError('This computer has no network card that is switched on.')
  const seconds = Number(options['seconds'] ?? 10)
  const hosts = items.flatMap(({ type, value }) => (type === 'host' ? ((value as { address?: string }).address ?? []) : []))
  // More than one can't be asked for, and all traffic has them too
  const address = options['address'] != null ? String(options['address']) : hosts.length === 1 ? hosts[0] : undefined
  const stopped = new AbortController()
  const stop = (): void => stopped.abort()
  for (const ask of ASKED_TO_STOP) process.once(ask, stop)
  try {
    const path = await record(cwd, { card, seconds, ...(address != null ? { address } : {}) }, { signal: stopped.signal, onStart: () => onOutput?.(`Recording from ${card} for ${times(seconds, 'second')}.\n`) })
    if (path == null) throw new ToolInputError('The recording was stopped before it began.')
    const session = openCaptureFile(path)
    try {
      const summary = finish(session.read())
      const passed = summary.packets > 0
      return {
        passed,
        summary: passed ? `Recorded ${times(summary.packets, 'packet')} in ${basename(path)}` : `There was no traffic${address != null ? ` with ${address}` : ''} on ${card}`,
        measures: [{ name: 'Packets', value: summary.packets, ok: passed }, { name: 'Conversations', value: summary.talks }, { name: 'From the first packet to the last', value: duration(summary.seconds) }],
        items: [await captureItem(cwd, summary)]
      }
    } finally {
      session.close()
    }
  } finally {
    for (const ask of ASKED_TO_STOP) process.off(ask, stop)
  }
}

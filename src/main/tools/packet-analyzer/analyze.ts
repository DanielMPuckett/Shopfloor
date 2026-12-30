import { basename } from 'path'
import { addressBits, addressMatch } from '../../../shared/capture/filter'
import { finish } from '../../../shared/capture/session'
import { times } from '../../../shared/capture/troubles'
import type { CaptureItem } from '../../../shared/item-types'
import type { PortItem } from '../../../shared/pipeline-types'
import type { ToolMeasure } from '../../../shared/tools'
import type { TalkRow } from '../../../shared/captures'
import type { RunToolAction, ToolActionInput } from '../actions'
import { ToolInputError } from '../input-error'
import { captureAt, captureItem, evidenceItem, listCaptures } from './files'
import { openCaptureFile } from './open-file'

/** More than this helps nobody, and the numbers say how many there are. */
const MOST = 20
/** Rows of the table for other tools. */
const MOST_ROWS = 5000
/** Conversations that never got going. */
const HANDSHAKE = ['refused', 'no-answer', 'handshake']

/** Fails on an address that nobody expected, a packet that was sent again, or a connection that didn't come about. */
export const analyze: RunToolAction = async (input) => {
  const { cwd, options, items } = input
  const expected = expectedOf(input)
  const mostRepeats = Number(options['repeats'] ?? 0)
  if (!Number.isInteger(mostRepeats) || mostRepeats < 0) throw new ToolInputError('--repeats has to be a whole number, such as 3.')
  const files = await filesOf(options['file'], items, cwd)

  const found = { unexpected: [] as Array<{ file: string; address: string; packets: number; no: number }>, failed: [] as Array<{ file: string; talk: TalkRow; item: PortItem }>, repeats: 0, problems: [] as string[], packets: 0 }
  const made: PortItem[] = []
  const rows: Array<Array<string | number>> = []
  let talks = 0
  for (const path of files) {
    const session = open(path)
    try {
      const summary = finish(session.read())
      const file = basename(path)
      const item = await captureItem(cwd, summary)
      made.push(item)
      found.packets += summary.packets
      found.repeats += summary.repeats
      if (summary.problem != null) found.problems.push(`${file}: ${summary.problem}`)
      talks += summary.talks
      const { packets, names } = session.index
      if (expected != null) {
        const isFine = names.map((name) => !isComputer(name) || expected.some((fits) => fits(name)))
        const seen = new Map<number, { packets: number; no: number }>()
        for (let i = 0; i < packets.size; i++) {
          for (const n of new Set([packets.from[i], packets.to[i]])) {
            if (isFine[n]) continue
            const known = seen.get(n)
            if (known == null) seen.set(n, { packets: 1, no: i + 1 })
            else known.packets++
          }
        }
        for (const [n, about] of seen) found.unexpected.push({ file, address: names[n], ...about })
      }
      for (const talk of session.talks(0, summary.talks)) {
        if (talk.troubles.some((t) => HANDSHAKE.includes(t.id))) found.failed.push({ file, talk, item })
        if (rows.length < MOST_ROWS) rows.push([file, talk.a, talk.b, talk.protocol, talk.packets, talk.bytes, talk.from, talk.to - talk.from, talk.troubles.map((t) => t.text).join(', ')])
      }
    } finally {
      session.close()
    }
  }

  const { unexpected, failed, repeats, problems } = found
  const isWithin = repeats <= mostRepeats
  const measures: ToolMeasure[] = [
    { name: 'Packets', value: found.packets },
    { name: 'Conversations', value: talks },
    { name: 'Unexpected addresses', value: expected == null ? 'Not checked, because --expect is left out' : unexpected.length, ...(expected != null ? { ok: unexpected.length === 0 } : {}) },
    { name: 'Connections that failed', value: failed.length, ok: failed.length === 0 },
    { name: 'Packets sent again', value: repeats, ok: isWithin },
    ...unexpected.slice(0, MOST).map((u) => ({ name: u.address, value: `Not expected, ${times(u.packets, 'packet')} from packet ${u.no} on${inFile(files, u.file)}`, ok: false })),
    ...failed.slice(0, MOST).map(({ file, talk }) => {
      const trouble = talk.troubles.find((t) => HANDSHAKE.includes(t.id))
      return { name: `${talk.a} to ${talk.b}`, value: `${trouble?.text ?? ''}, packet ${trouble?.no ?? talk.packets}${inFile(files, file)}`, ok: false }
    }),
    ...problems.map((value) => ({ name: 'Damaged file', value, ok: false }))
  ]
  const wrong = [
    ...(unexpected.length > 0 ? [times(unexpected.length, 'unexpected address', 'unexpected addresses')] : []),
    ...(failed.length > 0 ? [`${times(failed.length, 'connection')} that failed`] : []),
    ...(!isWithin ? [`${times(repeats, 'packet')} sent again`] : []),
    ...(problems.length > 0 ? [times(problems.length, 'damaged file')] : [])
  ]
  const what = files.length === 1 ? basename(files[0]) : times(files.length, 'capture')
  return {
    passed: wrong.length === 0,
    summary: wrong.length === 0 ? `Nothing went wrong in ${what}` : `${wrong.join(', ')} in ${what}`,
    measures,
    items: [
      ...made,
      ...failed.slice(0, MOST).map(({ item, talk }) => evidenceItem(item, talk)),
      ...(rows.length > 0 ? [conversations(rows, talks)] : [])
    ]
  }
}

const inFile = (files: readonly string[], file: string): string => (files.length > 1 ? `, in ${file}` : '')

function open(path: string): ReturnType<typeof openCaptureFile> {
  try {
    return openCaptureFile(path)
  } catch (err) {
    throw new ToolInputError(`${basename(path)} can't be read. ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** Groups and broadcasts belong to everybody, and hardware addresses are not what is asked for. */
function isComputer(name: string): boolean {
  const address = addressBits(name)
  if (address == null || address.bits === 0n) return false
  return address.size === 32 ? address.bits >> 28n !== 0xen && address.bits !== 0xffffffffn : address.bits >> 120n !== 0xffn
}

/** Null when nobody said what to expect. */
function expectedOf({ options, items }: ToolActionInput): Array<(address: string) => boolean> | null {
  const asked = String(options['expect'] ?? '').split(/[\s,]+/).filter(Boolean)
  const hosts = items.flatMap(({ type, value }) => (type === 'host' ? ((value as { address?: string }).address ?? []) : [])).filter((address) => addressMatch(address) != null)
  if (asked.length + hosts.length === 0) return null
  return [...asked, ...hosts].map((text) => {
    const fits = addressMatch(text)
    if (fits == null) throw new ToolInputError(`"${text}" is not an address. --expect takes addresses and networks, such as 192.168.1.20, 10.0.0.0/8.`)
    return fits
  })
}

/** The captures it was asked for: the option, or what it received, or else all of the project. */
async function filesOf(asked: unknown, items: PortItem[], cwd: string): Promise<string[]> {
  const at = (file: Parameters<typeof captureAt>[1]): string => {
    try {
      return captureAt(cwd, file)
    } catch (err) {
      throw new ToolInputError(err instanceof Error ? err.message : String(err))
    }
  }
  if (asked != null) return [at({ path: String(asked) })]
  const received = items.filter((item) => item.type === 'capture').map((item) => at((item.value as CaptureItem).file))
  if (received.length > 0) return [...new Set(received)]
  const all = (await listCaptures(cwd)).filter(({ file }) => file.in !== 'data').map(({ file }) => at(file))
  if (all.length === 0) throw new ToolInputError('There is no capture in this project.')
  return all
}

const COLUMNS = [['File', 'text'], ['From', 'text'], ['To', 'text'], ['Protocol', 'text'], ['Packets', 'number'], ['Bytes', 'number'], ['Starts at, in seconds', 'number'], ['Seconds', 'number'], ['Problems', 'text']] as const
const conversations = (rows: Array<Array<string | number>>, rowCount: number): PortItem => ({ type: 'dataset', version: 1, value: { name: 'Conversations', columns: COLUMNS.map(([name, type]) => ({ name, type })), rows, rowCount } })

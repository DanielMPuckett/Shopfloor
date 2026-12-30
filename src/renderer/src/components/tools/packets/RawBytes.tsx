import * as React from 'react'
import { cn } from '@renderer/lib/utils'
import type { ShownPacket } from '@shared/capture/read-packet'
import { partAt, type Part } from './PacketDetails'
import { VirtualRows } from './VirtualRows'

const HEIGHT = 22
const PER_ROW = 16
const hex = (n: number, digits: number): string => n.toString(16).padStart(digits, '0')
const letter = (n: number): string => (n >= 32 && n < 127 ? String.fromCharCode(n) : '·')

/** The bytes of a packet as they were on the network, beside the letters that they stand for. */
export function RawBytes({ packet, selected, onSelect }: { packet: ShownPacket; selected: Part | null; onSelect: (part: Part | null) => void }): React.JSX.Element {
  const [source, setSource] = React.useState(0)
  // What is selected in the details can be in other bytes than those shown
  React.useEffect(() => setSource(selected?.source ?? 0), [selected, packet.no])
  const { bytes } = packet.sources[source] ?? packet.sources[0]
  const from = selected?.source === source ? selected.at : -1
  const to = from + (selected?.length ?? 0)
  const isIn = (i: number): boolean => i >= from && i < to
  const pick = (e: React.MouseEvent<HTMLDivElement>): void => {
    const at = (e.target as HTMLElement).dataset['at']
    if (at != null) onSelect(partAt(packet, source, Number(at)))
  }
  return (
    <section aria-label="Bytes" className="flex h-52 shrink-0 flex-col border-t border-border bg-floor">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-5 py-1 text-xs">
        {packet.sources.length === 1 ? <h2 className="py-1 font-semibold text-text-muted">Bytes</h2> : packet.sources.map(({ title }, i) => (
          <button key={i} type="button" aria-pressed={i === source} onClick={() => setSource(i)} className="rounded-md px-2 py-1 font-semibold text-text-muted hover:text-text aria-pressed:bg-accent-subtle aria-pressed:text-text">{title}</button>
        ))}
      </div>
      <VirtualRows
        role="group"
        aria-label="Bytes in hexadecimal"
        tabIndex={0}
        className="flex-1 -outline-offset-2 font-mono text-xs"
        rowsClassName="w-max px-5 py-1"
        count={Math.ceil(bytes.length / PER_ROW)}
        height={HEIGHT}
        selected={from >= 0 ? Math.floor(from / PER_ROW) : 0}
        onClick={pick}
        row={(n) => {
          const cells = [...bytes.subarray(n * PER_ROW, (n + 1) * PER_ROW)]
          const cell = (kind: 'hex' | 'letter') => (b: number, i: number): React.JSX.Element => {
            const at = n * PER_ROW + i
            return <span key={at} data-at={at} className={cn('cursor-pointer', kind === 'hex' && 'px-1', kind === 'hex' && i === 8 && 'ml-2', isIn(at) && 'bg-text text-floor')}>{kind === 'hex' ? hex(b, 2) : letter(b)}</span>
          }
          return (
            <div key={n} style={{ height: HEIGHT }} className="flex items-center whitespace-pre">
              <span className="mr-4 text-text-faint">{hex(n * PER_ROW, 4)}</span>
              <span className="w-[27rem]">{cells.map(cell('hex'))}</span>
              <span>{cells.map(cell('letter'))}</span>
            </div>
          )
        }}
      />
    </section>
  )
}

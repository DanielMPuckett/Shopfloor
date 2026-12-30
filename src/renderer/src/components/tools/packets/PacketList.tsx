import * as React from 'react'
import { cn } from '@renderer/lib/utils'
import type { PacketRow } from '@shared/capture/read-packet'
import { VirtualRows } from './VirtualRows'

const HEAD = ['No.', 'Time', 'From', 'To', 'Protocol', 'What it does']
const COLUMNS = 'grid grid-cols-[6rem_5rem_minmax(7.5rem,1fr)_minmax(7.5rem,1fr)_5rem_minmax(11rem,3fr)]'
const HEIGHT = 32
const PART = 200

/** The rows of a view, loaded in parts as they are needed. */
export function useRows(id: string, view: number, count: number): { row: (i: number) => PacketRow | undefined; load: (from: number, count: number) => void } {
  const [, setLoaded] = React.useState(0)
  const parts = React.useRef<{ of: string; got: Map<number, PacketRow[] | null> }>({ of: '', got: new Map() })
  const of = `${id} ${view}`
  if (parts.current.of !== of) parts.current = { of, got: new Map() }
  const load = React.useCallback((from: number, wanted: number) => {
    const { got } = parts.current
    if (parts.current.of !== of) return
    for (let part = Math.floor(from / PART); part * PART < Math.min(count, from + wanted); part++) {
      const before = got.get(part)
      // A list that is still being made can have more in this part by now
      if (before === null || (before != null && before.length >= Math.min(PART, count - part * PART))) continue
      if (before == null) got.set(part, null)
      window.shopfloor.captures.rows(id, view, part * PART, PART).then(
        (rows) => {
          got.set(part, rows)
          setLoaded((n) => n + 1)
        },
        // Closed, or no longer the view that is shown
        () => void (got.get(part) == null && got.delete(part))
      )
    }
  }, [id, view, count, of])
  return { row: (i) => parts.current.got.get(Math.floor(i / PART))?.[i % PART], load }
}

export interface PacketListProps {
  count: number
  selected: number
  onSelect: (row: number) => void
  row: (i: number) => PacketRow | undefined
  onShow: (from: number, count: number) => void
}

/** Every packet of a view, one in each row. */
export function PacketList({ count, selected, onSelect, row, onShow }: PacketListProps): React.JSX.Element {
  const id = React.useId()
  const move = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const page = Math.max(1, Math.floor(e.currentTarget.clientHeight / HEIGHT) - 2)
    const next = { ArrowDown: selected + 1, ArrowUp: selected - 1, PageDown: selected + page, PageUp: selected - page, Home: 0, End: count - 1 }[e.key]
    if (next == null) return
    e.preventDefault()
    onSelect(Math.max(0, Math.min(count - 1, next)))
  }
  return (
    <VirtualRows
      role="grid"
      aria-label="Packets"
      aria-rowcount={count + 1}
      aria-activedescendant={`${id}-${selected}`}
      tabIndex={0}
      onKeyDown={move}
      count={count}
      height={HEIGHT}
      selected={selected}
      onShow={onShow}
      className="min-h-64 flex-1 -outline-offset-2"
      rowsClassName="min-w-2xl"
      head={
        <div role="row" aria-rowindex={1} className={cn(COLUMNS, 'border-b border-border text-xs text-text-muted')}>
          {HEAD.map((h) => <span key={h} role="columnheader" className="px-2 py-2 font-medium first:pl-5">{h}</span>)}
        </div>
      }
      row={(i) => {
        const p = row(i)
        const isProblem = p != null && (p.isUnreadable || p.notes.length > 0)
        return (
          <div
            key={i}
            id={`${id}-${i}`}
            role="row"
            aria-rowindex={i + 2}
            aria-selected={i === selected}
            onClick={() => onSelect(i)}
            style={{ height: HEIGHT }}
            className={cn(COLUMNS, 'cursor-pointer items-center border-b border-border/50 text-sm tabular-nums hover:bg-accent-subtle aria-selected:bg-accent-subtle')}
          >
            {(p == null ? ['', '', '', '', '', ''] : [p.no, p.time.toFixed(3), p.from, p.to, p.protocol, p.info]).map((text, n) => (
              <span key={n} role="gridcell" title={n > 1 ? String(text) : undefined} className={cn('truncate px-2', n === 0 && 'pl-5', n === 5 && isProblem && 'font-medium')}>{text}</span>
            ))}
          </div>
        )
      }}
    />
  )
}

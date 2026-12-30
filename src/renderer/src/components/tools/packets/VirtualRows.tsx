import * as React from 'react'
import { cn } from '@renderer/lib/utils'

/** A browser can't make anything higher than about 33 million pixels, which a million rows come close to. */
const HIGHEST = 20_000_000

export interface VirtualRowsProps {
  count: number
  /** The height of each row, in pixels. */
  height: number
  /** Above the rows, and scrolls sideways with them. */
  head?: React.ReactNode
  /** Kept in view when it changes. */
  selected?: number
  /** The rows that are visible, to load them. */
  onShow?: (from: number, count: number) => void
  row: (i: number) => React.ReactNode
  className?: string
  /** For the narrowest that the rows can get before they scroll sideways. */
  rowsClassName?: string
}

/** Scrolls through any number of rows, and has only the visible ones on the page. */
export function VirtualRows({ count, height, head, selected, onShow, row, className, rowsClassName, ...rest }: VirtualRowsProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>): React.JSX.Element {
  const box = React.useRef<HTMLDivElement>(null)
  const top = React.useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = React.useState(0)
  const [room, setRoom] = React.useState(400)
  const shown = Math.ceil(room / height) + 1
  const total = Math.min(count * height, HIGHEST)
  /** Rows that the end of the scroll bar is away from the start. */
  const span = Math.max(0, count - room / height)
  const way = Math.max(1, total - room)
  const place = Math.min(span, (scroll / way) * span)
  const first = Math.floor(place)

  React.useLayoutEffect(() => {
    const el = box.current
    if (el == null) return
    const measure = (): void => setRoom(Math.max(height, el.clientHeight - (top.current?.offsetHeight ?? 0)))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [height])
  React.useEffect(() => onShow?.(first, Math.min(shown, count - first)), [onShow, first, shown, count])
  const before = React.useRef<{ selected?: number; wasShown: boolean }>({ wasShown: true })
  React.useEffect(() => {
    const el = box.current
    if (el == null || selected == null) return
    // The person may have scrolled away from it on purpose
    if (selected === before.current.selected && !before.current.wasShown) return
    const now = Math.min(span, (el.scrollTop / way) * span)
    const next = selected < now ? selected : selected + 1 > now + room / height ? selected + 1 - room / height : null
    if (next != null && span > 0) el.scrollTop = (next / span) * way
    before.current = { selected, wasShown: true }
    // Scrolling itself must not bring it back
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, count, room])
  const isShown = selected != null && selected >= place - 1 && selected <= place + room / height
  const onScroll = (e: React.UIEvent<HTMLDivElement>): void => setScroll(e.currentTarget.scrollTop)
  React.useEffect(() => {
    if (before.current.selected === selected) before.current.wasShown = isShown
    // Only after a scroll: a smaller window hides it too, and then it is brought back
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroll])

  return (
    <div ref={box} className={cn('relative min-h-0 overflow-auto', className)} onScroll={onScroll} {...rest}>
      <div className={rowsClassName}>
        {head != null && <div ref={top} className="sticky top-0 z-10 bg-bg">{head}</div>}
        <div style={{ height: total }}>
          <div className="sticky overflow-hidden" style={{ top: top.current?.offsetHeight ?? 0, height: Math.min(room, count * height) }}>
            <div style={{ transform: `translateY(${-(place - first) * height}px)` }}>
              {Array.from({ length: Math.max(0, Math.min(shown, count - first)) }, (_, n) => row(first + n))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

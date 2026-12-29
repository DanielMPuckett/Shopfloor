import * as React from 'react'
import type { DebtCheck } from '@shared/ipc-types'
import { relativeTime } from '@renderer/lib/relative-time'

const HEIGHT = 120
const PAD = { top: 12, right: 44, bottom: 10, left: 36 }

const problemsOf = (check: DebtCheck): number | null => (check.failures.length > 0 ? null : check.errors + check.warnings)

function describe(check: DebtCheck): string {
  if (check.failures.length > 0) return 'Failed'
  return `${check.errors} error${check.errors === 1 ? '' : 's'}, ${check.warnings} warning${check.warnings === 1 ? '' : 's'}`
}

/** How many problems each check found. A failed check has no count: it breaks the line and gets a mark of its own. */
export function DebtTrend({ checks }: { checks: DebtCheck[] }): React.JSX.Element {
  const box = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(640)
  const [at, setAt] = React.useState<number | null>(null)

  React.useLayoutEffect(() => {
    if (box.current == null) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(200, entry.contentRect.width)))
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  const counts = checks.map(problemsOf)
  const top = Math.max(1, ...counts.map((n) => n ?? 0))
  const x = (i: number): number => PAD.left + (i / Math.max(1, checks.length - 1)) * (width - PAD.left - PAD.right)
  const y = (n: number): number => PAD.top + (1 - n / top) * (HEIGHT - PAD.top - PAD.bottom)
  const line = counts.map((n, i) => (n == null ? '' : `${i === 0 || counts[i - 1] == null ? 'M' : 'L'}${x(i)},${y(n)}`)).join('')
  const last = counts.length - 1
  const newest = counts.findLastIndex((n) => n != null)
  const newestCount = counts[newest]
  const shown = at == null ? null : checks[at]

  function follow(event: React.PointerEvent<SVGSVGElement>): void {
    const step = (width - PAD.left - PAD.right) / Math.max(1, checks.length - 1)
    const from = event.clientX - event.currentTarget.getBoundingClientRect().left - PAD.left
    setAt(Math.min(last, Math.max(0, Math.round(from / step))))
  }

  return (
    <div ref={box} className="relative">
      <svg aria-hidden="true" width={width} height={HEIGHT} onPointerMove={follow} onPointerLeave={() => setAt(null)} className="block text-xs">
        {[0, top].map((n) => (
          <React.Fragment key={n}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(n)} y2={y(n)} stroke="var(--color-border)" />
            <text x={PAD.left - 8} y={y(n)} dy="0.35em" textAnchor="end" fill="var(--color-text-muted)">{n.toLocaleString()}</text>
          </React.Fragment>
        ))}
        {at != null && <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-text-muted)" />}
        <path d={line} fill="none" stroke="var(--color-text)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {counts.map((n, i) =>
          n == null ? (
            <circle key={i} cx={x(i)} cy={y(0)} r={4} fill="var(--color-failed)" stroke="var(--color-bg)" strokeWidth={2} />
          ) : i === newest || i === at || (counts[i - 1] == null && counts[i + 1] == null) ? (
            <circle key={i} cx={x(i)} cy={y(n)} r={4} fill="var(--color-text)" stroke="var(--color-bg)" strokeWidth={2} />
          ) : null
        )}
        {newestCount != null && (
          <text x={x(newest) + 10} y={y(newestCount)} dy="0.35em" fill="var(--color-text)" className="font-semibold">{newestCount.toLocaleString()}</text>
        )}
      </svg>
      {shown != null && at != null && (
        <div
          className="pointer-events-none absolute top-0 whitespace-nowrap rounded-md border border-border bg-bg-subtle px-2 py-1 text-xs"
          style={x(at) > width / 2 ? { right: width - x(at) + 12 } : { left: x(at) + 12 }}
        >
          <span className="block font-semibold text-text">{describe(shown)}</span>
          <span className="text-text-muted">{relativeTime(shown.at)}</span>
        </div>
      )}
      <table className="sr-only">
        <caption>Problems at each check</caption>
        <thead><tr><th>Checked</th><th>Found</th></tr></thead>
        <tbody>
          {checks.map((check, i) => <tr key={i}><td>{new Date(check.at).toLocaleString()}</td><td>{describe(check)}</td></tr>)}
        </tbody>
      </table>
    </div>
  )
}

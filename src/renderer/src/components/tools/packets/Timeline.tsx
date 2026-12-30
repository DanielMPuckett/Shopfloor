import * as React from 'react'
import type { CaptureView, TimeMark } from '@shared/captures'

const LANE = 24

/** "0.4 ms", "12 s" or "3 min": as short as it can be. */
export function duration(seconds: number): string {
  const [n, unit] = seconds < 0.001 ? [seconds * 1e6, 'µs'] : seconds < 1 ? [seconds * 1000, 'ms'] : seconds < 120 ? [seconds, 's'] : seconds < 7200 ? [seconds / 60, 'min'] : [seconds / 3600, 'h']
  return `${Number(n.toPrecision(n < 100 ? 2 : 4)).toLocaleString('en-US')} ${unit}`
}

/** A time in the capture, with as many digits as tell the ends of the timeline apart. */
function clockAt(seconds: number, view: CaptureView): string {
  const [factor, unit] = view.to < 1 ? [1000, 'ms'] : [1, 's']
  const digits = Math.max(0, Math.min(9, Math.ceil(1 - Math.log10(((view.to - view.from) * factor) / 4))))
  return `${(seconds * factor).toLocaleString('en-US', { maximumFractionDigits: digits })} ${unit}`
}

/** Where the packets of a view are in time, one lane for each protocol. */
export function Timeline({ view, selected, onSelect }: { view: CaptureView; selected?: { time: number }; onSelect: (mark: TimeMark) => void }): React.JSX.Element | null {
  const span = view.to - view.from
  if (view.count < 2 || span <= 0) return null
  const height = view.lanes.length * LANE
  const percent = (at: number): string => `${at * 100}%`
  const now = selected != null && selected.time >= view.from && selected.time <= view.to ? percent((selected.time - view.from) / span) : null
  return (
    <figure className="shrink-0 border-b border-border bg-floor px-5 py-3 text-2xs">
      <figcaption className="mb-1 text-xs text-text-muted">{view.count.toLocaleString('en-US')} packets over {duration(span)}</figcaption>
      <div className="flex">
        <ul className="w-20 shrink-0 text-text-muted">
          {view.lanes.map((lane) => <li key={lane.protocol} className="truncate" style={{ height: LANE, lineHeight: `${LANE}px` }}>{lane.protocol}</li>)}
        </ul>
        <div className="min-w-0 flex-1 pr-3">
          <svg width="100%" height={height} className="block overflow-visible" role="img" aria-label="Packets over time">
            {now != null && <line x1={now} x2={now} y1={0} y2={height} stroke="var(--color-text-muted)" strokeDasharray="2 4" />}
            {view.lanes.map((lane, n) => {
              const y = (n + 0.5) * LANE
              return (
                <g key={lane.protocol}>
                  <line x1={0} x2="100%" y1={y} y2={y} stroke="var(--color-border)" />
                  {lane.marks.map((mark) => (
                    <circle
                      key={mark.at}
                      cx={percent(mark.at)}
                      cy={y}
                      r={Math.min(8, 3.5 + Math.log10(mark.packets) * 1.5)}
                      fill={mark.hasProblem ? 'var(--color-failed)' : 'var(--color-text-muted)'}
                      className="cursor-pointer hover:fill-text"
                      onClick={() => onSelect(mark)}
                    >
                      <title>{mark.packets === 1 ? `Packet ${mark.no}` : `${mark.packets} packets from ${mark.no} on`}{mark.hasProblem ? ', with a problem' : ''}</title>
                    </circle>
                  ))}
                </g>
              )
            })}
          </svg>
          <div className="flex justify-between text-text-faint">
            {[0, 0.25, 0.5, 0.75, 1].map((at) => <span key={at} className="-mx-8 w-16 text-center">{clockAt(view.from + at * span, view)}</span>)}
          </div>
        </div>
      </div>
    </figure>
  )
}

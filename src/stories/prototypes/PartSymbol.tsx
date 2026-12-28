import * as React from 'react'
import type { PartDefinition, PinSide } from './parts'

export const PIN_GAP = 28
const LEAD = 26

export function symbolSize(part: PartDefinition): { w: number; h: number } {
  const longest = (side: PinSide): number => Math.max(0, ...part.pins.filter((p) => p.side === side).map((p) => p.name.length))
  const rows = Math.max(1, part.pins.filter((p) => p.side === 'Left').length, part.pins.filter((p) => p.side === 'Right').length)
  return { w: Math.max(110, (longest('Left') + longest('Right')) * 7 + 44), h: rows * PIN_GAP + 16 }
}

export interface PartSymbolProps {
  part: PartDefinition
  label: string
  x: number
  y: number
  nets?: Record<string, string>
  selected?: boolean
  onSelect?: () => void
}

/** Draws a part from its definition, so every tool shows the same symbol. */
export function PartSymbol({ part, label, x, y, nets, selected = false, onSelect }: PartSymbolProps): React.JSX.Element {
  const { w, h } = symbolSize(part)
  const select = onSelect != null
    ? {
        role: 'button', tabIndex: 0, 'aria-label': `${label}, ${part.name}`, 'aria-pressed': selected, className: 'cursor-pointer', onClick: onSelect,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onSelect()
          }
        }
      }
    : {}
  return (
    <g {...select}>
      <text x={x + w / 2} y={y - 10} textAnchor="middle" className="text-xs" fontWeight={600} fill="var(--color-text)">{part.name || 'New part'}</text>
      <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--color-node)" stroke={selected ? 'var(--color-text)' : 'var(--color-waiting)'} strokeWidth={selected ? 3 : 1.5} />
      {(['Left', 'Right'] as const).flatMap((side) =>
        part.pins.filter((p) => p.side === side).map((pin, i) => {
          const py = y + 22 + i * PIN_GAP
          const left = side === 'Left'
          const edge = left ? x : x + w
          const end = left ? edge - LEAD : edge + LEAD
          const net = nets?.[pin.id]
          const open = nets != null && net == null
          return (
            <g key={pin.id}>
              <path d={`M${edge} ${py} H${end}`} stroke="var(--color-text-muted)" strokeWidth={2} />
              <circle cx={end} cy={py} r={4} fill={open ? 'var(--color-floor)' : 'var(--color-text-muted)'} stroke={open ? 'var(--color-needs-you)' : 'var(--color-text-muted)'} strokeWidth={2} />
              <text x={left ? edge + 7 : edge - 7} y={py + 5} textAnchor={left ? 'start' : 'end'} className="text-2xs" fill="var(--color-text)">{pin.name}</text>
              <text x={left ? edge - 6 : edge + 6} y={py - 5} textAnchor={left ? 'end' : 'start'} className="text-2xs" fill="var(--color-text-muted)">{pin.number}</text>
              {net != null && (
                <text x={left ? end - 9 : end + 9} y={py + 5} textAnchor={left ? 'end' : 'start'} className="text-2xs" fill="var(--color-text)">{net}</text>
              )}
            </g>
          )
        })
      )}
      <text x={x + w / 2} y={y + h + 18} textAnchor="middle" className="text-2xs" fill="var(--color-text-muted)">
        {label}{part.value !== '' && `, ${part.value}`}
      </text>
    </g>
  )
}

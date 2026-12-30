import * as React from 'react'
import type { PartPin, PartValue } from '@shared/item-types'

const PIN_GAP = 28
const LEAD = 26
const LETTER = 7

/** What a pin takes in is on the left, and what it gives on the right. Pins that do neither fill up both sides. */
export function pinSides(pins: readonly PartPin[]): { left: PartPin[]; right: PartPin[] } {
  const left: PartPin[] = []
  const right: PartPin[] = []
  const either: PartPin[] = []
  for (const pin of pins) {
    if (pin.kind === 'input' || pin.kind === 'power-in') left.push(pin)
    else if (pin.kind === 'passive' || pin.kind === 'unspecified' || pin.kind === 'free' || pin.kind === 'not-connected') either.push(pin)
    else right.push(pin)
  }
  for (const pin of either) (left.length <= right.length ? left : right).push(pin)
  return { left, right }
}

/** A part drawn from its pins, in a picture of its own. */
export function PartSymbol({ name, value: { value, prefix, pins } }: { name: string; value: PartValue }): React.JSX.Element {
  const sides = pinSides(pins)
  const longest = (side: PartPin[]): number => Math.max(0, ...side.map((p) => p.name.length))
  const w = Math.max(110, (longest(sides.left) + longest(sides.right)) * LETTER + 44)
  const h = Math.max(1, sides.left.length, sides.right.length) * PIN_GAP + 16
  const label = `${(prefix ?? 'U').toUpperCase()}?`
  const width = Math.max(420, w + 200)
  const height = Math.max(300, h + 160)
  const [x, y] = [(width - w) / 2, (height - h) / 2]
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full p-4" role="img" aria-label={`Symbol of ${name || 'the new part'}`}>
      <text x={x + w / 2} y={y - 10} textAnchor="middle" className="text-xs" fontWeight={600} fill="var(--color-text)">{name || 'New part'}</text>
      <rect x={x} y={y} width={w} height={h} rx={3} fill="var(--color-node)" stroke="var(--color-waiting)" strokeWidth={1.5} />
      {([['left', sides.left], ['right', sides.right]] as const).flatMap(([side, list]) =>
        list.map((pin, i) => {
          const left = side === 'left'
          const at = y + 22 + i * PIN_GAP
          const edge = left ? x : x + w
          const out = left ? -1 : 1
          return (
            <g key={`${side} ${i}`}>
              <path d={`M${edge} ${at} h${out * LEAD}`} stroke="var(--color-text-muted)" strokeWidth={2} />
              <circle cx={edge + out * LEAD} cy={at} r={4} fill="var(--color-text-muted)" />
              <text x={edge - out * 7} y={at + 5} textAnchor={left ? 'start' : 'end'} className="text-2xs" fill="var(--color-text)">{pin.name}</text>
              <text x={edge + out * 6} y={at - 5} textAnchor={left ? 'end' : 'start'} className="text-2xs" fill="var(--color-text-muted)">{pin.number}</text>
            </g>
          )
        })
      )}
      <text x={x + w / 2} y={y + h + 18} textAnchor="middle" className="text-2xs" fill="var(--color-text-muted)">{[label, value].filter(Boolean).join(', ')}</text>
    </svg>
  )
}

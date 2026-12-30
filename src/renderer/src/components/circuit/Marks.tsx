import * as React from 'react'
import { fontSize, textRows, type Mark, type Role } from '@shared/circuit/draw'
import { pathText } from '@shared/circuit/svg'

/** Told apart by weight and brightness. Colour stays free for states. */
const INK: Record<Role, string> = {
  body: 'var(--color-text)',
  pin: 'var(--color-text-muted)',
  'pin-text': 'var(--color-text-muted)',
  ref: 'var(--color-text)',
  value: 'var(--color-text-muted)',
  wire: 'var(--color-text-muted)',
  bus: 'var(--color-text-muted)',
  dot: 'var(--color-text)',
  label: 'var(--color-text)',
  unused: 'var(--color-text-muted)',
  block: 'var(--color-text)',
  note: 'var(--color-text-muted)',
  drawing: 'var(--color-waiting)'
}

function MarkView({ mark }: { mark: Mark }): React.JSX.Element {
  const ink = INK[mark.role]
  if (mark.kind === 'text') {
    const [x, y] = mark.at
    return (
      <text fill={ink} fontSize={fontSize(mark.size)} textAnchor={mark.align} fontWeight={mark.role === 'ref' ? 600 : undefined} transform={mark.turn != null ? `rotate(-90 ${x} ${y})` : undefined}>
        {textRows(mark).map((row, i) => (
          <tspan key={i} x={x} y={row.y}>
            {row.runs.map(({ text, style }, j) =>
              style == null ? text : style === 'over' ? <tspan key={j} textDecoration="overline">{text}</tspan> : <tspan key={j} baselineShift={style} fontSize="70%">{text}</tspan>
            )}
          </tspan>
        ))}
      </text>
    )
  }
  const look = { stroke: mark.width > 0 ? ink : 'none', strokeWidth: mark.width, fill: mark.fill === 'line' ? ink : mark.fill === 'paper' ? 'var(--color-node)' : 'none' }
  if (mark.kind === 'circle') return <circle cx={mark.at[0]} cy={mark.at[1]} r={mark.radius} {...look} />
  return <path d={pathText(mark.steps)} strokeLinecap="round" strokeLinejoin="round" {...look} />
}

/** Lines and texts of a drawing, inside an svg whose unit is a millimetre. */
export function Marks({ marks }: { marks: readonly Mark[] }): React.JSX.Element {
  return <>{marks.map((mark, i) => <MarkView key={i} mark={mark} />)}</>
}

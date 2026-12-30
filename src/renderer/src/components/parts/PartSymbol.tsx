import * as React from 'react'
import { boxOfMarks, drawPart, grown, partTexts } from '@shared/circuit/draw'
import type { PartValue } from '@shared/item-types'
import { Marks } from '@components/circuit/Marks'

const START = { id: 'preview', part: 'preview', at: [0, 0] as [number, number] }

/** A small picture of a part, for a list. */
export function PartThumb({ value }: { value: PartValue }): React.JSX.Element {
  const { box, marks } = React.useMemo(() => drawPart(value, START), [value])
  const size = Math.max(box.right - box.left, box.bottom - box.top, 6) + 1
  const [x, y] = [(box.left + box.right - size) / 2, (box.top + box.bottom - size) / 2]
  return (
    <svg viewBox={`${x} ${y} ${size} ${size}`} className="size-9 shrink-0" aria-hidden="true">
      <Marks marks={marks.filter((mark) => mark.kind !== 'text')} />
    </svg>
  )
}

/** A part as it looks in a drawing. */
export function PartSymbol({ name, value }: { name: string; value: PartValue }): React.JSX.Element {
  const marks = React.useMemo(() => {
    const drawn = drawPart(value, START)
    return [...drawn.marks, ...partTexts(value, START, value.supply == null ? `${(value.prefix ?? 'U').toUpperCase()}?` : undefined, drawn)]
  }, [value])
  const { left, top, right, bottom } = grown(boxOfMarks(marks) ?? { left: 0, top: 0, right: 0, bottom: 0 }, 3)
  // Small parts aren't blown up
  const [w, h] = [Math.max(right - left, 60), Math.max(bottom - top, 40)]
  return (
    <svg viewBox={`${(left + right - w) / 2} ${(top + bottom - h) / 2} ${w} ${h}`} className="h-full w-full p-4" role="img" aria-label={`Symbol of ${name || 'the new part'}`}>
      <Marks marks={marks} />
    </svg>
  )
}

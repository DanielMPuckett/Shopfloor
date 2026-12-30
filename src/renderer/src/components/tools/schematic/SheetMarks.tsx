import * as React from 'react'
import type { Block, CircuitDesign, PlacedPart, SheetUse } from '@shared/circuit/design'
import { refAt, unitAt } from '@shared/circuit/design'
import { drawBlock, drawDot, drawDrawing, drawLabel, drawLine, drawNote, drawPart, drawUnused, partTexts, type Mark } from '@shared/circuit/draw'
import type { Point } from '@shared/circuit/symbol'
import type { PartValue } from '@shared/item-types'
import { Marks } from '@components/circuit/Marks'

// Every thing on a sheet is drawn again only when it changed: an edit gives the
// others back as the same objects. That is what keeps a large sheet smooth.

const Part = React.memo(function Part({ part, value, path }: { part: PlacedPart; value: PartValue; path: string }): React.JSX.Element {
  const unit = unitAt(part, path)
  const drawn = drawPart(value, part, unit)
  return <Marks marks={[...drawn.marks, ...partTexts(value, { ...part, unit }, refAt(part, path), drawn)]} />
})

const BlockView = React.memo(function BlockView({ block, sheetName }: { block: Block; sheetName: string }): React.JSX.Element {
  return <Marks marks={drawBlock(block, sheetName)} />
})

/** Something that looks the same as long as it is the same object. */
function thing<T>(draw: (item: T) => Mark | Mark[]): React.MemoExoticComponent<(props: { item: T }) => React.JSX.Element> {
  return React.memo(function Thing({ item }: { item: T }) {
    return <Marks marks={[draw(item)].flat()} />
  })
}
const Wire = thing((line: Point[]) => drawLine(line, 'wire'))
const Bus = thing((line: Point[]) => drawLine(line, 'bus'))
const Dot = thing(drawDot)
const Unused = thing(drawUnused)
const Label = thing(drawLabel)
const Note = thing(drawNote)
const Shape = thing(drawDrawing)

/** All that is on a sheet, from back to front. */
export const SheetMarks = React.memo(function SheetMarks({ design, use }: { design: CircuitDesign; use: SheetUse }): React.JSX.Element {
  const sheet = design.sheets[use.sheet]
  return (
    <>
      {sheet.drawings.map((item, i) => <Shape key={`d${i}`} item={item} />)}
      {sheet.blocks.map((block) => <BlockView key={block.id} block={block} sheetName={design.sheets[block.sheet].name} />)}
      {sheet.buses.map((item, i) => <Bus key={`b${i}`} item={item} />)}
      {sheet.taps.map((item, i) => <Wire key={`t${i}`} item={item} />)}
      {sheet.wires.map((item, i) => <Wire key={`w${i}`} item={item} />)}
      {sheet.dots.map((item, i) => <Dot key={`o${i}`} item={item} />)}
      {sheet.parts.map((part) => <Part key={part.id} part={part} value={design.library.part[part.part].value} path={use.path} />)}
      {sheet.labels.map((item, i) => <Label key={`l${i}`} item={item} />)}
      {sheet.unused.map((item, i) => <Unused key={`u${i}`} item={item} />)}
      {sheet.notes.map((item, i) => <Note key={`n${i}`} item={item} />)}
    </>
  )
})

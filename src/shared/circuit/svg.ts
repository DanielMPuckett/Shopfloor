import type { CircuitDesign, SheetUse } from './design'
import { refAt, unitAt } from './design'
import { boxOfMarks, drawBlock, drawDot, drawDrawing, drawLabel, drawLine, drawNote, drawPart, drawUnused, grown, paperSize, partTexts, textRuns, type Box, type Mark, type Role } from './draw'

/** All that is on one use of a sheet, from back to front. */
export function drawSheet(design: CircuitDesign, use: SheetUse): Mark[] {
  const sheet = design.sheets[use.sheet]
  return [
    ...sheet.drawings.map(drawDrawing),
    ...sheet.blocks.flatMap((block) => drawBlock(block, design.sheets[block.sheet].name)),
    ...sheet.buses.map((line) => drawLine(line, 'bus')),
    ...sheet.taps.map((tap) => drawLine(tap, 'wire')),
    ...sheet.wires.map((line) => drawLine(line, 'wire')),
    ...sheet.dots.map(drawDot),
    ...sheet.parts.flatMap((part) => {
      const { value } = design.library.part[part.part]
      const unit = unitAt(part, use.path)
      const drawn = drawPart(value, part, unit)
      return [...drawn.marks, ...partTexts(value, { ...part, unit }, refAt(part, use.path), drawn)]
    }),
    ...sheet.labels.flatMap(drawLabel),
    ...sheet.unused.map(drawUnused),
    ...sheet.notes.flatMap(drawNote)
  ]
}

/** Everything that was drawn, or else the paper, so that a picture is never empty. */
export function areaOf(design: CircuitDesign, use: SheetUse, marks: readonly Mark[]): Box {
  const [right, bottom] = paperSize(design.sheets[use.sheet].paper)
  return grown(boxOfMarks(marks) ?? { left: 0, top: 0, right, bottom }, 5)
}

const escaped = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
const n = (value: number): string => String(Math.round(value * 1000) / 1000)

/** Dark on white, for paper and other programs. Lines get a different weight and not a colour, so that a black and white print is as clear. */
const INK: Record<Role, string> = { body: '#1e2427', pin: '#1e2427', 'pin-text': '#414b4f', ref: '#1e2427', value: '#414b4f', wire: '#1e2427', bus: '#1e2427', dot: '#1e2427', label: '#1e2427', unused: '#1e2427', block: '#1e2427', note: '#414b4f', drawing: '#6f7c81' }
const PAPER_FILL = '#f2f4f1'

function svgMark(mark: Mark): string {
  const ink = INK[mark.role]
  if (mark.kind === 'text') {
    const [x, y] = mark.at
    const rows = mark.text.split('\n')
    const high = mark.size * 1.4
    // From the middle of a capital letter to the line it stands on
    const first = mark.sits === 'on' ? -(rows.length - 1) * high : mark.sits === 'under' ? mark.size : mark.size / 2 - ((rows.length - 1) * high) / 2
    const spans = rows.map((row, i) => {
      const runs = textRuns(row).map(({ text, style }) => {
        if (style === 'over') return `<tspan text-decoration="overline">${escaped(text)}</tspan>`
        if (style != null) return `<tspan baseline-shift="${style}" font-size="70%">${escaped(text)}</tspan>`
        return escaped(text)
      })
      return `<tspan x="${n(x)}" y="${n(y + first + i * high)}">${runs.join('')}</tspan>`
    })
    // The size of a font is more than the height of its capital letters
    return `<text fill="${ink}" font-size="${n(mark.size * 1.35)}" text-anchor="${mark.align}"${mark.role === 'ref' ? ' font-weight="600"' : ''}${mark.turn != null ? ` transform="rotate(-90 ${n(x)} ${n(y)})"` : ''}>${spans.join('')}</text>`
  }
  const look = `stroke="${mark.width > 0 ? ink : 'none'}" stroke-width="${n(mark.width)}" fill="${mark.fill === 'line' ? ink : mark.fill === 'paper' ? PAPER_FILL : 'none'}"`
  if (mark.kind === 'circle') return `<circle cx="${n(mark.at[0])}" cy="${n(mark.at[1])}" r="${n(mark.radius)}" ${look}/>`
  return `<path d="${pathText(mark.steps)}" stroke-linecap="round" stroke-linejoin="round" ${look}/>`
}

export const pathText = (steps: Extract<Mark, { kind: 'path' }>['steps']): string => steps.map(([letter, ...numbers]) => letter + numbers.map(n).join(' ')).join('')

/** One sheet as a picture. */
export function sheetSvg(design: CircuitDesign, use: SheetUse): string {
  const marks = drawSheet(design, use)
  const { left, top, right, bottom } = areaOf(design, use, marks)
  const [w, h] = [right - left, bottom - top]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}mm" height="${n(h)}mm" viewBox="${n(left)} ${n(top)} ${n(w)} ${n(h)}" font-family="'Barlow Semi Condensed', 'Arial Narrow', Arial, sans-serif"><rect x="${n(left)}" y="${n(top)}" width="${n(w)}" height="${n(h)}" fill="#ffffff"/>${marks.map(svgMark).join('')}</svg>\n`
}

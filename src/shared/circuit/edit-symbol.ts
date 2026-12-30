import type { PartPin, PartValue } from '../item-types'
import { symbolOf } from './design'
import { boxOf, boxOfMarks, drawPart, drawShape, grown, isInBox, touches, type Box } from './draw'
import { boxSymbol, GRID, tidy, type PartSymbol, type Point, type SymbolPin, type SymbolShape } from './symbol'

// ---------------------------------------------------------------------------
// Drawing the symbol of a part. Every function gives a new part. A part that
// has no symbol of its own gets one with the first change, which starts as the
// box that it had.
// ---------------------------------------------------------------------------

/** One pin or shape of a symbol, by its place in the list: `pins 2`. */
export type Piece = `pins ${number}` | `shapes ${number}`

const listOf = (piece: Piece): 'pins' | 'shapes' => (piece.startsWith('pins ') ? 'pins' : 'shapes')
const indexOf = (piece: Piece): number => Number(piece.slice(piece.indexOf(' ') + 1))
export const pieces = ({ pins, shapes }: PartSymbol): Piece[] => [...shapes.map((_, i): Piece => `shapes ${i}`), ...pins.map((_, i): Piece => `pins ${i}`)]
export const pinOfPiece = (symbol: PartSymbol, piece: Piece): SymbolPin | undefined => (listOf(piece) === 'pins' ? symbol.pins[indexOf(piece)] : undefined)
export const shapeOfPiece = (symbol: PartSymbol, piece: Piece): SymbolShape | undefined => (listOf(piece) === 'shapes' ? symbol.shapes[indexOf(piece)] : undefined)

const withSymbol = (part: PartValue, change: (symbol: PartSymbol) => PartSymbol): PartValue => ({ ...part, symbol: change(symbolOf(part)) })

/** Shapes can sit between the places for wires, and pins can't. */
export const FINE = GRID / 2
export const onFine = ([x, y]: Point): Point => [tidy(Math.round(x / FINE) * FINE), tidy(Math.round(y / FINE) * FINE)]
const add = ([a, b]: Point, [c, d]: Point): Point => [tidy(a + c), tidy(b + d)]

function moved(shape: SymbolShape, by: Point): SymbolShape {
  switch (shape.kind) {
    case 'line': return { ...shape, points: shape.points.map((p) => add(p, by)) }
    case 'curve': return { ...shape, points: shape.points.map((p) => add(p, by)) as [Point, Point, Point, Point] }
    case 'box': return { ...shape, from: add(shape.from, by), to: add(shape.to, by) }
    case 'arc': return { ...shape, from: add(shape.from, by), through: add(shape.through, by), to: add(shape.to, by) }
    default: return { ...shape, at: add(shape.at, by) }
  }
}

export function movePieces(part: PartValue, chosen: readonly Piece[], by: Point): PartValue {
  if (chosen.length === 0 || (by[0] === 0 && by[1] === 0)) return part
  return withSymbol(part, (symbol) => ({
    ...symbol,
    pins: symbol.pins.map((pin, i) => (chosen.includes(`pins ${i}`) ? { ...pin, at: add(pin.at, by) } : pin)),
    shapes: symbol.shapes.map((shape, i) => (chosen.includes(`shapes ${i}`) ? moved(shape, by) : shape))
  }))
}

const LEFT_OF = { right: 'up', up: 'left', left: 'down', down: 'right' } as const
const DIRECTION = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] } as const

/** Turns pins around the end at the body, so that they stay on it. */
export const turnPieces = (part: PartValue, chosen: readonly Piece[]): PartValue =>
  chosen.some((piece) => listOf(piece) === 'pins')
    ? withSymbol(part, (symbol) => ({
        ...symbol,
        pins: symbol.pins.map((pin, i) => {
          if (!chosen.includes(`pins ${i}`)) return pin
          const towards = LEFT_OF[pin.towards]
          const [[ax, ay], [bx, by]] = [DIRECTION[pin.towards], DIRECTION[towards]]
          return { ...pin, towards, at: add(pin.at, [(ax - bx) * pin.length, (ay - by) * pin.length]) }
        })
      }))
    : part

const cleaned = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T

export const changePin = (part: PartValue, piece: Piece, patch: Partial<SymbolPin>): PartValue =>
  withSymbol(part, (symbol) => ({ ...symbol, pins: symbol.pins.map((pin, i) => (piece === `pins ${i}` ? cleaned({ ...pin, ...patch }) : pin)) }))
export const changeShape = (part: PartValue, piece: Piece, patch: object): PartValue =>
  withSymbol(part, (symbol) => ({ ...symbol, shapes: symbol.shapes.map((shape, i) => (piece === `shapes ${i}` ? cleaned({ ...shape, ...patch }) : shape)) }))

/** Without them. A pin is then no longer a pin of the part either, unless it has another place. */
export function removePieces(part: PartValue, chosen: readonly Piece[]): PartValue {
  if (chosen.length === 0) return part
  const symbol = symbolOf(part)
  const pins = symbol.pins.filter((_, i) => !chosen.includes(`pins ${i}`))
  const shapes = symbol.shapes.filter((_, i) => !chosen.includes(`shapes ${i}`))
  return { ...part, pins: part.pins.filter((p) => pins.some((q) => q.pin === p.number) || !symbol.pins.some((q) => q.pin === p.number)), symbol: { ...symbol, pins, shapes } }
}

export const addShape = (part: PartValue, shape: SymbolShape): { part: PartValue; piece: Piece } => ({
  part: withSymbol(part, (symbol) => ({ ...symbol, shapes: [...symbol.shapes, shape] })),
  piece: `shapes ${symbolOf(part).shapes.length}`
})

export const nextPinNumber = (pins: readonly PartPin[]): string => String(Math.max(0, ...pins.map((p) => Number(p.number) || 0)) + 1)

/** A new pin with its open end here, pointing to the middle of the body. */
export function addPin(part: PartValue, at: Point, unit?: number): { part: PartValue; piece: Piece } {
  const symbol = symbolOf(part)
  const number = nextPinNumber(part.pins)
  const body = bodyOf(part, unit)
  const towards = body != null && at[1] < body.top ? 'down' : body != null && at[1] > body.bottom ? 'up' : at[0] > (body != null ? (body.left + body.right) / 2 : 0) ? 'left' : 'right'
  return {
    part: { ...part, pins: [...part.pins, { number, name: '', kind: 'passive' }], symbol: { ...symbol, pins: [...symbol.pins, { pin: number, at, towards, length: 2 * GRID, ...(unit != null ? { unit } : {}) }] } },
    piece: `pins ${symbol.pins.length}`
  }
}

const bodyOf = (part: PartValue, unit = 1): Box | null => {
  const shapes = symbolOf(part).shapes.filter((s) => (s.unit ?? unit) === unit && s.kind !== 'text')
  return shapes.length > 0 ? boxOfMarks(shapes.map((s) => drawShape(s, 'body'))) : null
}

/** Takes over a changed list of pins: a new number, a new pin or one less. */
export function withPins(part: PartValue, pins: PartPin[]): PartValue {
  if (part.symbol == null) return { ...part, pins }
  const { symbol } = part
  if (pins.length === part.pins.length) {
    const i = pins.findIndex((p, at) => p.number !== part.pins[at].number)
    if (i < 0) return { ...part, pins }
    const [from, to] = [part.pins[i].number, pins[i].number]
    // While a person types, a pin can have no number or that of another one. The symbol keeps the old one until then.
    const isClear = (list: readonly PartPin[], number: string): boolean => number !== '' && list.filter((p) => p.number === number).length === 1
    const old = isClear(part.pins, from) ? from : symbol.pins.find((p) => !part.pins.some((q) => q.number === p.pin))?.pin
    if (!isClear(pins, to) || old == null) return { ...part, pins }
    return { ...part, pins, symbol: { ...symbol, pins: symbol.pins.map((p) => (p.pin === old ? { ...p, pin: to } : p)) } }
  }
  let next = part
  const gone = symbol.pins.flatMap((p, i): Piece[] => (pins.some((q) => q.number === p.pin) ? [] : [`pins ${i}`]))
  if (gone.length > 0) next = removePieces(next, gone)
  for (const { number } of pins.filter((p) => !part.pins.some((q) => q.number === p.number))) {
    const { part: more, piece } = addPin(next, freePlace(next))
    next = changePin(more, piece, { pin: number })
  }
  return { ...next, pins }
}

/** Below the last pin on the right, where nothing is yet. */
function freePlace(part: PartValue): Point {
  const symbol = symbolOf(part)
  const body = bodyOf(part) ?? { left: 0, top: 0, right: 0, bottom: 0 }
  const x = Math.ceil(body.right / GRID) * GRID + 2 * GRID
  let y = Math.ceil(body.top / GRID) * GRID + GRID
  while (symbol.pins.some((p) => Math.abs(p.at[0] - x) < 0.01 && Math.abs(p.at[1] - y) < 0.01)) y += 2 * GRID
  return [tidy(x), tidy(y)]
}

/** Back to the box that Shopfloor draws by itself. */
export function withoutSymbol({ symbol: _, ...part }: PartValue): PartValue {
  return part
}

/** Moves the middle of everything to 0, 0, which is the place that a part is held by. */
export function centred(part: PartValue): PartValue {
  const symbol = part.symbol ?? boxSymbol(part.pins)
  const ends = boxOf(symbol.pins.map((p) => p.at))
  if (ends == null) return part
  const by: Point = [-tidy(Math.round((ends.left + ends.right) / 2 / GRID) * GRID), -tidy(Math.round((ends.top + ends.bottom) / 2 / GRID) * GRID)]
  return movePieces(part, pieces(symbol), by)
}

export const unitsIn = ({ pins, shapes }: PartSymbol): number[] => [...new Set([...pins, ...shapes].flatMap((piece) => piece.unit ?? []))].sort((a, b) => a - b)

/** The pieces that one unit shows. */
export const shownIn = (symbol: PartSymbol, unit: number): Piece[] =>
  pieces(symbol).filter((piece) => {
    const { unit: of, style } = (listOf(piece) === 'pins' ? symbol.pins : symbol.shapes)[indexOf(piece)]
    return (of ?? unit) === unit && (style ?? 1) === 1
  })

export function boxOfPiece(symbol: PartSymbol, piece: Piece): Box | null {
  const pin = pinOfPiece(symbol, piece)
  if (pin != null) {
    const [dx, dy] = DIRECTION[pin.towards]
    return boxOf([pin.at, add(pin.at, [dx * pin.length, dy * pin.length])])
  }
  const shape = shapeOfPiece(symbol, piece)
  return shape != null ? boxOfMarks([drawShape(shape, 'body')]) : null
}

/** What is at a position. Pins go first, and then the smallest thing, so that a body never hides what is in it. */
export function pieceAt(symbol: PartSymbol, unit: number, at: Point, reach: number): Piece | null {
  const size = (b: Box): number => (b.right - b.left) * (b.bottom - b.top)
  const hits = shownIn(symbol, unit).flatMap((piece) => {
    const box = boxOfPiece(symbol, piece)
    return box != null && isInBox(at, grown(box, reach)) ? [{ piece, size: piece.startsWith('pins ') ? -1 : size(box) }] : []
  })
  return hits.sort((a, b) => a.size - b.size)[0]?.piece ?? null
}

export const piecesIn = (symbol: PartSymbol, unit: number, area: Box): Piece[] =>
  shownIn(symbol, unit).filter((piece) => {
    const box = boxOfPiece(symbol, piece)
    return box != null && touches(box, area) && (piece.startsWith('pins ') || (isInBox([box.left, box.top], area) && isInBox([box.right, box.bottom], area)))
  })

const SHAPE_NAMES = { line: 'Line', box: 'Box', circle: 'Circle', arc: 'Arc', curve: 'Curve', text: 'Text' } as const
export function nameOfPiece(part: PartValue, piece: Piece): string {
  const symbol = symbolOf(part)
  const pin = pinOfPiece(symbol, piece)
  if (pin != null) return ['Pin', pin.pin, part.pins.find((p) => p.number === pin.pin)?.name].filter(Boolean).join(' ')
  const shape = shapeOfPiece(symbol, piece)
  return shape == null ? '' : shape.kind === 'text' ? `Text ${shape.text}` : SHAPE_NAMES[shape.kind]
}

/** Around all of it. */
export const boxOfPart = (part: PartValue, unit: number): Box => drawPart(part, { at: [0, 0] }, unit).box

// ---------------------------------------------------------------------------
// Shapes that are being drawn, and the points to pull on
// ---------------------------------------------------------------------------

/** Pulling on one of these changes the form of a shape. */
export function handlesOf(shape: SymbolShape): Point[] {
  switch (shape.kind) {
    case 'line':
    case 'curve': return shape.points
    case 'box': return [shape.from, [shape.to[0], shape.from[1]], shape.to, [shape.from[0], shape.to[1]]]
    case 'circle': return [[tidy(shape.at[0] + shape.radius), shape.at[1]]]
    case 'arc': return [shape.from, shape.through, shape.to]
    case 'text': return []
  }
}

/** The shape with that point somewhere else. Null where nothing would be left of it. */
export function pulled(shape: SymbolShape, handle: number, to: Point): SymbolShape | null {
  const next = ((): SymbolShape => {
    switch (shape.kind) {
      case 'line': {
        const last = shape.points.length - 1
        const isClosed = last > 1 && isSame(shape.points[0], shape.points[last])
        return { ...shape, points: shape.points.map((p, i) => (i === handle || (isClosed && handle % last === 0 && i % last === 0) ? to : p)) }
      }
      case 'curve': return { ...shape, points: shape.points.map((p, i) => (i === handle ? to : p)) as [Point, Point, Point, Point] }
      case 'box': {
        const from: Point = [handle === 0 || handle === 3 ? to[0] : shape.from[0], handle < 2 ? to[1] : shape.from[1]]
        return { ...shape, from, to: [handle === 1 || handle === 2 ? to[0] : shape.to[0], handle >= 2 ? to[1] : shape.to[1]] }
      }
      case 'circle': return { ...shape, radius: tidy(Math.hypot(to[0] - shape.at[0], to[1] - shape.at[1])) }
      case 'arc': return { ...shape, [(['from', 'through', 'to'] as const)[handle]]: to }
      case 'text': return shape
    }
  })()
  return isDrawable(next) ? next : null
}

const isSame = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]
const isDrawable = (shape: SymbolShape): boolean =>
  shape.kind === 'box' ? shape.from[0] !== shape.to[0] && shape.from[1] !== shape.to[1]
  : shape.kind === 'circle' ? shape.radius > 0
  : shape.kind === 'arc' ? !isSame(shape.from, shape.to) && !isSame(shape.from, shape.through) && !isSame(shape.through, shape.to)
  : shape.kind === 'line' ? shape.points.some((p) => !isSame(p, shape.points[0]))
  : true

export type Drawn = 'line' | 'box' | 'circle' | 'arc'
/** How many clicks make one. A line goes on until it ends. */
export const CLICKS: Record<Drawn, number> = { line: Infinity, box: 2, circle: 2, arc: 3 }

/** What these clicks make: corners, a middle and an edge, or both ends and the bend between them. Null for too few. */
export function shapeFrom(kind: Drawn, clicks: readonly Point[]): SymbolShape | null {
  const [a, b, c] = clicks
  if (a == null || b == null) return null
  const shape: SymbolShape =
    kind === 'line' ? { kind, points: clicks.filter((p, i) => i === 0 || !isSame(p, clicks[i - 1])) }
    : kind === 'box' ? { kind, from: [Math.min(a[0], b[0]), Math.min(a[1], b[1])], to: [Math.max(a[0], b[0]), Math.max(a[1], b[1])], fill: 'paper' }
    : kind === 'circle' ? { kind, at: a, radius: tidy(Math.hypot(b[0] - a[0], b[1] - a[1])) }
    : c != null ? { kind, from: a, through: c, to: b }
    : { kind: 'line', points: [a, b] }
  return isDrawable(shape) ? shape : null
}

/** One more unit, such as the next gate of a chip. What was there becomes the first one. */
export function addUnit(part: PartValue): { part: PartValue; unit: number } {
  const units = unitsIn(symbolOf(part))
  if (units.length > 0) return { part, unit: Math.max(...units) + 1 }
  const first = <T extends object>(piece: T): T & { unit: number } => ({ ...piece, unit: 1 })
  return { part: withSymbol(part, (symbol) => ({ ...symbol, pins: symbol.pins.map(first), shapes: symbol.shapes.map(first) })), unit: 2 }
}

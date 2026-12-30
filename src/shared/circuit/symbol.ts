import { z } from 'zod'

// ---------------------------------------------------------------------------
// How a part is drawn. Positions are in millimetres with y going down, and
// the part's own position is 0, 0.
// ---------------------------------------------------------------------------

/** The finest step of a position: a ten-thousandth of a millimetre, the same as KiCad's. */
export const STEPS_PER_MM = 10_000
/** Pins, and so wires, sit on this grid. The same as KiCad's, so that parts of both fit each other. */
export const GRID = 1.27

const mm = z.number().min(-100_000).max(100_000)
export const point = z.tuple([mm, mm])
export type Point = z.infer<typeof point>

/** Set on what belongs to one unit of a part, such as one of the four gates in a chip. Every unit has the rest. */
const unit = z.number().int().positive().optional()
/** Set on what belongs to the second way of drawing a part. */
const style = z.number().int().positive().optional()
const look = { width: z.number().nonnegative().optional(), fill: z.enum(['line', 'paper']).optional() }

const shapes = {
  line: z.strictObject({ kind: z.literal('line'), points: z.array(point).min(2), ...look }),
  box: z.strictObject({ kind: z.literal('box'), from: point, to: point, ...look }),
  circle: z.strictObject({ kind: z.literal('circle'), at: point, radius: z.number().positive(), ...look }),
  arc: z.strictObject({ kind: z.literal('arc'), from: point, through: point, to: point, ...look }),
  curve: z.strictObject({ kind: z.literal('curve'), points: z.tuple([point, point, point, point]), ...look }),
  text: z.strictObject({ kind: z.literal('text'), at: point, text: z.string(), size: z.number().positive().optional(), turn: z.literal(90).optional(), align: z.enum(['left', 'right']).optional() })
}
const inPart = { unit, style }

/** A line, a box and so on, drawn on a sheet. */
export const drawing = z.discriminatedUnion('kind', [shapes.line, shapes.box, shapes.circle, shapes.arc, shapes.curve, shapes.text])
export type Drawing = z.infer<typeof drawing>

const symbolShape = z.discriminatedUnion('kind', [
  shapes.line.extend(inPart), shapes.box.extend(inPart), shapes.circle.extend(inPart),
  shapes.arc.extend(inPart), shapes.curve.extend(inPart), shapes.text.extend(inPart)
])
export type SymbolShape = z.infer<typeof symbolShape>

const symbolPin = z.strictObject({
  /** The number of the pin. A pin that is on several units has several places. */
  pin: z.string().min(1),
  /** The end that a wire connects to. */
  at: point,
  /** From there to the body. */
  towards: z.enum(['left', 'right', 'up', 'down']),
  length: z.number().nonnegative(),
  mark: z.enum(['inverted', 'clock', 'inverted-clock', 'low']).optional(),
  hidden: z.literal(true).optional(),
  unit,
  style
})
export type SymbolPin = z.infer<typeof symbolPin>

export const partSymbol = z.strictObject({
  pins: z.array(symbolPin),
  shapes: z.array(symbolShape),
  /** Left out of the drawing where they say nothing, such as on a resistor. */
  hide: z.array(z.enum(['numbers', 'names'])).optional(),
  /** How far the names are inside the body. 0 puts them on the pin. */
  nameGap: z.number().nonnegative().optional()
})
export type PartSymbol = z.infer<typeof partSymbol>

const SPACING = 2 * GRID

/** The box a part gets until somebody draws its symbol: inputs and supplies on the left, the rest on the right. */
export function boxSymbol(pins: ReadonlyArray<{ number: string; name: string; kind: string }>): PartSymbol {
  const onLeft = pins.length === 1 ? [...pins] : pins.filter((p) => p.kind === 'input' || p.kind === 'power-in')
  const left = onLeft.length > 0 && onLeft.length < pins.length ? onLeft : pins.slice(0, Math.ceil(pins.length / 2))
  const right = pins.filter((p) => !left.includes(p))
  const longest = (side: typeof pins): number => Math.max(0, ...side.map((p) => p.name.length))
  const half = Math.max(4, Math.ceil((longest(left) + longest(right) + 2) / 2)) * GRID
  const top = -Math.floor(Math.max(left.length, right.length) / 2) * SPACING
  const place = (side: typeof pins, towards: 'left' | 'right'): SymbolPin[] =>
    side.map((p, i) => ({ pin: p.number, at: [tidy((towards === 'right' ? -1 : 1) * (half + SPACING)), tidy(top + i * SPACING)], towards, length: SPACING }))
  const rows = Math.max(left.length, right.length, 1)
  return {
    pins: [...place(left, 'right'), ...place(right, 'left')],
    shapes: [{ kind: 'box', from: [tidy(-half), tidy(top - SPACING)], to: [tidy(half), tidy(top + rows * SPACING)], fill: 'paper' }]
  }
}

export interface Placement {
  at: Point
  /** Against the clock. */
  turn?: 90 | 180 | 270
  /** Turned over after turning: `x` swaps top and bottom, `y` swaps left and right. */
  mirror?: 'x' | 'y'
}

const steps = (n: number): number => Math.round(n * STEPS_PER_MM)
/** Without the small errors of adding fractions, so that two ends that touch have the same position. */
export const tidy = (n: number): number => steps(n) / STEPS_PER_MM + 0

/** Where a direction of the part points on the sheet. */
export function turned([x, y]: Point, { turn, mirror }: Pick<Placement, 'turn' | 'mirror'>): Point {
  const [a, b] = turn === 90 ? [y, -x] : turn === 180 ? [-x, -y] : turn === 270 ? [-y, x] : [x, y]
  return [tidy(mirror === 'y' ? -a : a), tidy(mirror === 'x' ? -b : b)]
}

/** The other way round: which direction of the part this one on the sheet is. */
export function turnedBack([x, y]: Point, placement: Pick<Placement, 'turn' | 'mirror'>): Point {
  const [[a, b], [c, d]] = [turned([1, 0], placement), turned([0, 1], placement)]
  return [x * a + y * b, x * c + y * d]
}

/** Where a position in the part is on the sheet. */
export function placed(p: Point, placement: Placement): Point {
  const [x, y] = turned(p, placement)
  return [tidy(placement.at[0] + x), tidy(placement.at[1] + y)]
}

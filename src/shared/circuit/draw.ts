import type { PartValue } from '../item-types'
import { isShown, symbolOf, type Block, type NetLabel, type Note, type PlacedPart, type Sheet } from './design'
import { placed, tidy, turned, type Drawing, type Placement, type Point } from './symbol'

// ---------------------------------------------------------------------------
// How a sheet looks, as plain lines and texts. The screen, pictures and PDF
// files all draw these, so a drawing looks the same everywhere.
// ---------------------------------------------------------------------------

/** What a mark belongs to. Each way of drawing gives every role its own colour. */
export type Role = 'body' | 'pin' | 'pin-text' | 'ref' | 'value' | 'wire' | 'bus' | 'dot' | 'label' | 'unused' | 'block' | 'note' | 'drawing'

export type Step = ['M' | 'L', number, number] | ['C', number, number, number, number, number, number] | ['Z']

export type Mark =
  | { kind: 'path'; role: Role; steps: Step[]; width: number; fill?: 'line' | 'paper'; dashed?: true }
  | { kind: 'circle'; role: Role; at: Point; radius: number; width: number; fill?: 'line' | 'paper' }
  | { kind: 'text'; role: Role; at: Point; text: string; size: number; align: 'start' | 'middle' | 'end'; sits: 'on' | 'middle' | 'under'; turn?: 90 }

export const TEXT = 1.27
/** Roughly how wide a letter is, as a part of its height. */
const LETTER = 0.62
const THIN = 0.15
const LINE = 0.25

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export function boxOf(points: readonly Point[]): Box | null {
  if (points.length === 0) return null
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
  // Not Math.min(...xs): a large sheet has more points than a call can have arguments
  const least = (all: number[]): number => all.reduce((a, b) => (b < a ? b : a))
  const most = (all: number[]): number => all.reduce((a, b) => (b > a ? b : a))
  return { left: least(xs), top: least(ys), right: most(xs), bottom: most(ys) }
}

const around = (a: Box, b: Box | null): Box => (b == null ? a : { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) })
const middle = (box: Box): Point => [(box.left + box.right) / 2, (box.top + box.bottom) / 2]
export const grown = (box: Box, by: number): Box => ({ left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by })
export const isInBox = ([x, y]: Point, box: Box): boolean => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
export const touches = (a: Box, b: Box): boolean => a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

const lines = (points: readonly Point[], closed = false): Step[] => [...points.map(([x, y], i): Step => [i === 0 ? 'M' : 'L', x, y]), ...(closed ? ([['Z']] as Step[]) : [])]

/** The middle of the circle through three positions. Null when they are on one line. */
export function centreOf([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point): Point | null {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
  if (Math.abs(d) < 1e-9) return null
  const [a, b, c] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy]
  return [(a * (by - cy) + b * (cy - ay) + c * (ay - by)) / d, (a * (cx - bx) + b * (ax - cx) + c * (bx - ax)) / d]
}

/** An arc as curves of at most a quarter turn. */
function arc(from: Point, through: Point, to: Point): Step[] {
  const centre = centreOf(from, through, to)
  if (centre == null) return lines([from, through, to])
  const [cx, cy] = centre
  const radius = Math.hypot(from[0] - cx, from[1] - cy)
  const angleAt = ([x, y]: Point): number => Math.atan2(y - cy, x - cx)
  const full = 2 * Math.PI
  const ahead = (a: number, b: number): number => (((b - a) % full) + full) % full
  const start = angleAt(from)
  const clockwise = ahead(start, angleAt(through)) <= ahead(start, angleAt(to))
  const sweep = clockwise ? ahead(start, angleAt(to)) : -ahead(angleAt(to), start)
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)))
  const step = sweep / count
  const reach = (4 / 3) * Math.tan(step / 4) * radius
  const steps: Step[] = [['M', from[0], from[1]]]
  for (let i = 0; i < count; i++) {
    const [a, b] = [start + i * step, start + (i + 1) * step]
    const end: Point = i === count - 1 ? to : [cx + radius * Math.cos(b), cy + radius * Math.sin(b)]
    steps.push(['C', cx + radius * Math.cos(a) - reach * Math.sin(a), cy + radius * Math.sin(a) + reach * Math.cos(a), end[0] + reach * Math.sin(b), end[1] - reach * Math.cos(b), end[0], end[1]])
  }
  return steps
}

/** One shape, with `at` to put it where it belongs. */
export function drawShape(shape: Drawing, role: Role, at: (p: Point) => Point = (p) => p, isTurned = false): Mark {
  if (shape.kind === 'text') {
    const upright = (shape.turn === 90) !== isTurned
    return { kind: 'text', role, at: at(shape.at), text: shape.text, size: shape.size ?? TEXT, align: shape.align === 'left' ? 'start' : shape.align === 'right' ? 'end' : 'middle', sits: 'middle', ...(upright ? { turn: 90 } : {}) }
  }
  const look = { role, width: shape.width ?? LINE, ...(shape.fill != null ? { fill: shape.fill } : {}) }
  switch (shape.kind) {
    case 'line': {
      const [first, last] = [shape.points[0], shape.points[shape.points.length - 1]]
      return { kind: 'path', steps: lines(shape.points.map(at), first[0] === last[0] && first[1] === last[1]), ...look }
    }
    case 'box':
      return { kind: 'path', steps: lines([shape.from, [shape.to[0], shape.from[1]] as Point, shape.to, [shape.from[0], shape.to[1]] as Point].map(at), true), ...look }
    case 'circle':
      return { kind: 'circle', at: at(shape.at), radius: shape.radius, ...look }
    case 'arc':
      return { kind: 'path', steps: arc(at(shape.from), at(shape.through), at(shape.to)), ...look }
    case 'curve': {
      const [a, b, c, d] = shape.points.map(at)
      return { kind: 'path', steps: [['M', ...a], ['C', ...b, ...c, ...d]], ...look }
    }
  }
}

function pointsOf(mark: Mark): Point[] {
  if (mark.kind === 'circle') return [[mark.at[0] - mark.radius, mark.at[1] - mark.radius], [mark.at[0] + mark.radius, mark.at[1] + mark.radius]]
  if (mark.kind === 'path') return mark.steps.flatMap((step): Point[] => (step[0] === 'Z' ? [] : [[step[step.length - 2] as number, step[step.length - 1] as number]]))
  const rows = mark.text.split('\n')
  const long = Math.max(...rows.map((row) => plainText(row).length)) * mark.size * LETTER
  const high = rows.length * mark.size * 1.4
  const along = mark.align === 'start' ? [0, long] : mark.align === 'end' ? [-long, 0] : [-long / 2, long / 2]
  const across = mark.sits === 'on' ? [-high, 0] : mark.sits === 'under' ? [0, high] : [-high / 2, high / 2]
  const [x, y] = mark.at
  return mark.turn === 90 ? [[x + across[0], y - along[1]], [x + across[1], y - along[0]]] : [[x + along[0], y + across[0]], [x + along[1], y + across[1]]]
}

export const boxOfMarks = (marks: readonly Mark[]): Box | null => boxOf(marks.flatMap(pointsOf))

// ---------------------------------------------------------------------------
// Text such as ~{RESET}, V_{IN} and 10^{3}
// ---------------------------------------------------------------------------

export interface TextRun {
  text: string
  style?: 'over' | 'sub' | 'super'
}

const STYLES = { '~': 'over', _: 'sub', '^': 'super' } as const

export function textRuns(text: string): TextRun[] {
  const runs: TextRun[] = []
  let last = 0
  for (const found of text.matchAll(/([~_^])\{([^{}]*)\}/g)) {
    if (found.index > last) runs.push({ text: text.slice(last, found.index) })
    runs.push({ text: found[2], style: STYLES[found[1] as keyof typeof STYLES] })
    last = found.index + found[0].length
  }
  if (last < text.length) runs.push({ text: text.slice(last) })
  return runs
}

/** The lines of a text, and where each stands. */
export function textRows({ text, size, sits, at }: Extract<Mark, { kind: 'text' }>): Array<{ y: number; runs: TextRun[] }> {
  const rows = text.split('\n')
  const high = size * 1.4
  // From the middle of a capital letter to the line it stands on
  const first = sits === 'on' ? -(rows.length - 1) * high : sits === 'under' ? size : size / 2 - ((rows.length - 1) * high) / 2
  return rows.map((row, i) => ({ y: at[1] + first + i * high, runs: textRuns(row) }))
}

/** The size of a font is more than the height of its capital letters. */
export const fontSize = (size: number): number => size * 1.35

export const plainText = (text: string): string => textRuns(text).map((run) => run.text).join('')

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

const DIRECTION = { right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1] } as const
const isSideways = ({ turn }: Pick<Placement, 'turn'>): boolean => turn === 90 || turn === 270

export interface DrawnPart {
  /** Without its label and value. */
  marks: Mark[]
  /** Around its body and pins. */
  box: Box
  /** Around its body only. */
  body: Box
}

/** The symbol of a part, where it is placed. */
export function drawPart(value: PartValue, part: Placement & Pick<PlacedPart, 'style'>, unit = 1): DrawnPart {
  const symbol = symbolOf(value)
  const at = (p: Point): Point => placed(p, part)
  const body = symbol.shapes.filter((s) => isShown(s, unit, part.style)).map((s) => drawShape(s, s.kind === 'text' ? 'pin-text' : 'body', at, isSideways(part)))
  const marks: Mark[] = []
  const ends: Point[] = []
  const names = new Map(value.pins.map((p) => [p.number, p.name]))
  // Several pins on one place show the number of the first one
  const written = new Set<string>()
  for (const pin of symbol.pins) {
    if (pin.hidden === true || !isShown(pin, unit, part.style)) continue
    const end = at(pin.at)
    ends.push(end)
    const [dx, dy] = turned([...DIRECTION[pin.towards]], part)
    const along = (far: number, aside = 0): Point => [tidy(end[0] + dx * far + Math.abs(dy) * aside), tidy(end[1] + dy * far + Math.abs(dx) * aside)]
    const inverted = pin.mark === 'inverted' || pin.mark === 'inverted-clock'
    const bubble = inverted ? 0.6 : 0
    if (pin.length > 0) marks.push({ kind: 'path', role: 'pin', steps: lines([end, along(pin.length - 2 * bubble)]), width: LINE })
    if (inverted) marks.push({ kind: 'circle', role: 'pin', at: along(pin.length - bubble), radius: bubble, width: THIN })
    if (pin.mark === 'clock' || pin.mark === 'inverted-clock') marks.push({ kind: 'path', role: 'pin', steps: lines([along(pin.length, -0.6), along(pin.length + 0.9), along(pin.length, 0.6)]), width: THIN })
    if (pin.mark === 'low') marks.push({ kind: 'path', role: 'pin', steps: lines([along(pin.length), along(pin.length - 1.27, -0.9), along(pin.length - 1.27)]), width: THIN })
    const place = `${end[0]} ${end[1]}`
    if (written.has(place)) continue
    written.add(place)
    const upright = dy !== 0 ? { turn: 90 as const } : {}
    const name = names.get(pin.pin) ?? ''
    if (name !== '' && symbol.hide?.includes('names') !== true) {
      const gap = symbol.nameGap ?? 0.508
      // Inside the body, or above the pin where there is no room inside
      const outward = dx > 0 || dy < 0
      if (gap > 0) marks.push({ kind: 'text', role: 'pin-text', at: along(pin.length + gap + (pin.mark?.includes('clock') === true ? 0.6 : 0)), text: name, size: TEXT, align: outward ? 'start' : 'end', sits: 'middle', ...upright })
      else marks.push({ kind: 'text', role: 'pin-text', at: along(pin.length / 2, -0.3), text: name, size: TEXT, align: 'middle', sits: 'on', ...upright })
    }
    if (symbol.hide?.includes('numbers') !== true && value.supply == null) {
      const under = symbol.nameGap === 0 && name !== '' && symbol.hide?.includes('names') !== true
      marks.push({ kind: 'text', role: 'pin-text', at: along(pin.length / 2, under ? 0.3 : -0.3), text: pin.pin, size: TEXT * 0.85, align: 'middle', sits: under ? 'under' : 'on', ...upright })
    }
  }
  const [x, y] = part.at
  const drawnBody = boxOfMarks(body.filter((m) => m.kind !== 'text')) ?? boxOf(ends) ?? { left: x, top: y, right: x, bottom: y }
  const box = around(drawnBody, boxOf(ends))
  return { marks: [...body, ...marks], box, body: drawnBody }
}

/** Where a label and value go that nobody has moved: beside a tall part, above and below a wide one. */
export function partTexts(value: PartValue, part: PlacedPart, ref: string | undefined, drawn: DrawnPart): Mark[] {
  const shown = part.value ?? value.value ?? ''
  const { body } = drawn
  const [x, y] = middle(body)
  const unitName = new Set(symbolOf(value).pins.map((p) => p.unit).filter((u) => u != null)).size > 1 && ref != null ? unitLetter(part.unit ?? 1) : ''
  const text = (role: 'ref' | 'value', content: string, auto: Omit<Extract<Mark, { kind: 'text' }>, 'kind' | 'role' | 'text' | 'size'>): Mark[] => {
    const own = part.texts?.[role]
    if (content === '' || own?.hide === true) return []
    if (own == null) return [{ kind: 'text', role, text: content, size: TEXT, ...auto }]
    return [{ kind: 'text', role, text: content, size: TEXT, at: own.at, align: own.align === 'left' ? 'start' : own.align === 'right' ? 'end' : 'middle', sits: 'middle', ...(own.turn != null ? { turn: 90 } : {}) }]
  }
  if (value.supply != null) {
    // On the side that the wire doesn't come from
    const above = y <= part.at[1]
    return text('value', shown, { at: [x, above ? body.top - 0.4 : body.bottom + 0.4], align: 'middle', sits: above ? 'on' : 'under' })
  }
  const label = ref != null && ref !== '' ? `${ref}${unitName}` : ''
  const tall = drawn.box.bottom - drawn.box.top > drawn.box.right - drawn.box.left && body.right - body.left < 8
  if (tall) {
    const right = body.right + 0.8
    return [...text('ref', label, { at: [right, y - 1], align: 'start', sits: 'middle' }), ...text('value', shown, { at: [right, y + 1], align: 'start', sits: 'middle' })]
  }
  return [...text('ref', label, { at: [x, body.top - 0.6], align: 'middle', sits: 'on' }), ...text('value', shown, { at: [x, body.bottom + 0.6], align: 'middle', sits: 'under' })]
}

/** Units are A, B and so on, as in U2B. */
export function unitLetter(unit: number): string {
  let letters = ''
  for (let n = unit; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters
  return letters
}

// ---------------------------------------------------------------------------
// Everything else on a sheet
// ---------------------------------------------------------------------------

export const drawLine = (points: readonly Point[], role: 'wire' | 'bus'): Mark => ({ kind: 'path', role, steps: lines(points), width: role === 'bus' ? 0.6 : 0.2 })
export const drawDot = (at: Point): Mark => ({ kind: 'circle', role: 'dot', at, radius: 0.45, width: 0, fill: 'line' })
export const drawUnused = ([x, y]: Point): Mark => ({ kind: 'path', role: 'unused', steps: [['M', x - 0.7, y - 0.7], ['L', x + 0.7, y + 0.7], ['M', x + 0.7, y - 0.7], ['L', x - 0.7, y + 0.7]], width: 0.2 })

const OUTWARD: Record<0 | 90 | 180 | 270, Point> = { 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] }

export function drawLabel({ reach, name, at, turn, signal }: NetLabel): Mark[] {
  const [dx, dy] = OUTWARD[turn ?? 0]
  const upright = dy !== 0 ? { turn: 90 as const } : {}
  const align = dx > 0 || dy < 0 ? ('start' as const) : ('end' as const)
  const along = (far: number, aside: number): Point => [at[0] + dx * far + Math.abs(dy) * aside, at[1] + dy * far + Math.abs(dx) * aside]
  if (reach === 'sheet') return [{ kind: 'text', role: 'label', at: along(0.2, -0.25), text: name, size: TEXT, align, sits: 'on', ...upright }]
  const half = 0.95
  // The arrow points the way the signal goes: into the wire, or out of it
  const [near, far] = [signal === 'input' || signal === 'both', signal === 'output' || signal === 'both']
  if (reach === 'block') {
    const box = [along(0, near ? 0 : -half), ...(near ? [along(half, -half)] : []), along(far ? half : 2 * half, -half), ...(far ? [along(2 * half, 0)] : []), along(far ? half : 2 * half, half), along(near ? half : 0, half)]
    return [
      { kind: 'path', role: 'label', steps: lines(near ? box : [along(0, -half), ...box.slice(1), along(0, half)], true), width: THIN },
      { kind: 'text', role: 'label', at: along(2 * half + 0.5, 0), text: name, size: TEXT, align, sits: 'middle', ...upright }
    ]
  }
  const long = plainText(name).length * TEXT * LETTER + 2 * half + 0.6
  const outline = [near ? along(0, 0) : along(0, -half), ...(near ? [along(half, -half)] : []), along(far ? long - half : long, -half), ...(far ? [along(long, 0)] : []), along(far ? long - half : long, half), along(near ? half : 0, half)]
  return [
    { kind: 'path', role: 'label', steps: lines(outline, true), width: THIN },
    { kind: 'text', role: 'label', at: along(half + 0.3, 0), text: name, size: TEXT, align, sits: 'middle', ...upright }
  ]
}

export function drawBlock({ at: [x, y], size: [w, h], name, pins }: Block, sheetName: string): Mark[] {
  return [
    { kind: 'path', role: 'block', steps: lines([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true), width: LINE, fill: 'paper' },
    { kind: 'text', role: 'ref', at: [x, y - 0.5], text: name, size: TEXT * 1.15, align: 'start', sits: 'on' },
    { kind: 'text', role: 'value', at: [x, y + h + 0.5], text: sheetName, size: TEXT, align: 'start', sits: 'under' },
    ...pins.flatMap((pin): Mark[] => {
      const [px, py] = pin.at
      const side = px <= x ? 'left' : px >= tidy(x + w) ? 'right' : py <= y ? 'top' : 'bottom'
      const inward: Point = side === 'left' ? [1, 0] : side === 'right' ? [-1, 0] : side === 'top' ? [0, 1] : [0, -1]
      return [
        { kind: 'circle', role: 'pin', at: pin.at, radius: 0.35, width: THIN, fill: 'line' },
        { kind: 'text', role: 'pin-text', at: [px + inward[0], py + inward[1]], text: pin.name, size: TEXT, align: side === 'left' || side === 'bottom' ? 'start' : 'end', sits: 'middle', ...(inward[1] !== 0 ? { turn: 90 } : {}) }
      ]
    })
  ]
}

export function drawNote({ text, at, turn, align, size = TEXT, box }: Note): Mark[] {
  const frame: Mark[] = box != null ? [{ kind: 'path', role: 'drawing', steps: lines([at, [at[0] + box[0], at[1]], [at[0] + box[0], at[1] + box[1]], [at[0], at[1] + box[1]]], true), width: THIN }] : []
  const start: Point = box != null ? [at[0] + 0.8 + (align === 'left' ? 0 : box[0] / 2 - 0.8), at[1] + 0.8] : at
  return [...frame, { kind: 'text', role: 'note', at: start, text, size, align: align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle', sits: box != null ? 'under' : 'middle', ...(turn != null ? { turn } : {}) }]
}

export const drawDrawing = (shape: Drawing): Mark => drawShape(shape, 'drawing')

/** The width and height of paper, in millimetres. */
export function paperSize(paper: Sheet['paper'] = 'A4'): Point {
  if (typeof paper !== 'string') return paper
  const [name, upright] = paper.split(' ')
  const known: Record<string, Point> = { A5: [210, 148], A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841], A: [279.4, 215.9], B: [431.8, 279.4], C: [558.8, 431.8], D: [863.6, 558.8], E: [1117.6, 863.6], USLetter: [279.4, 215.9], USLegal: [355.6, 215.9], USLedger: [431.8, 279.4] }
  const [w, h] = known[name] ?? known['A4']
  return upright === 'upright' ? [h, w] : [w, h]
}

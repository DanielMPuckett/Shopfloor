import * as React from 'react'
import type { Problem } from '@shared/circuit/check'
import type { CircuitDesign, NetLabel, SheetUse } from '@shared/circuit/design'
import { boxOf, drawBlock, drawDot, drawLabel, drawLine, drawNote, drawPart, grown, type Box } from '@shared/circuit/draw'
import { addBlock } from '@shared/circuit/edit-blocks'
import {
  addBus, addLabel, addNote, addWire, avoidOn, boxOfThing, copy, endsOn, everything, keyOf, labelOfThing, labelTurn, mirror, mirrored, move, onGrid, paste, placePart, remove, route, sheetPins, stillThere, straightened, thingAt, thingsIn, toggle, turnedLeft, turnLeft,
  type Clip, type Placed, type SheetPin, type Thing
} from '@shared/circuit/edit'
import { isOn } from '@shared/circuit/nets'
import { CHECK_RULES } from '@shared/circuit/rules'
import { GRID, type Placement, type Point } from '@shared/circuit/symbol'
import type { PartValue } from '@shared/item-types'
import type { KeptEntry } from '@shared/library/kinds'
import { Marks } from '@components/circuit/Marks'
import { StateLabel, WORK_STATE, type WorkState } from '@components/ui/StateLabel'
import { SheetMarks } from './SheetMarks'

/** What the next click or Enter does. */
export type Mode =
  | { kind: 'select' }
  | ({ kind: 'place'; entry: KeptEntry } & Pick<Placement, 'turn' | 'mirror'>)
  | { kind: 'note'; text: string }
  /** Without `turn`, it points away from what it is put on. */
  | { kind: 'label'; label: Omit<NetLabel, 'at' | 'turn'>; turn?: 0 | 90 | 180 | 270 }
  /** Shows a sheet that is there, or else a new one. */
  | { kind: 'block'; name: string; sheet?: string }
  /** Without corners, it still has to begin. */
  | { kind: 'wire'; corners: Point[]; firstUp: boolean; isBus?: true }
  | { kind: 'move'; things: readonly Thing[]; from: Point }

export const SELECT: Mode = { kind: 'select' }
export const WIRE: Mode = { kind: 'wire', corners: [], firstUp: false }
export const BUS: Mode = { ...WIRE, isBus: true }

export interface CanvasHandle {
  focus: () => void
  /** Shows the whole sheet. */
  fit: () => void
  zoom: (by: number) => void
  /** Brings a thing into view, with the cursor on it. */
  show: (thing: Thing) => void
  /** Brings a place into view, with the cursor on it. */
  goTo: (at: Point) => void
  /** Begins a wire at a pin. */
  wireFrom: (pin: SheetPin) => void
}

export interface SheetCanvasProps {
  design: CircuitDesign
  use: SheetUse
  selection: readonly Thing[]
  /** What the wiring check found on this sheet. */
  problems?: readonly Problem[]
  /** The one that is explained. */
  problem?: Problem
  mode: Mode
  onMode: (mode: Mode) => void
  onSelect: (things: readonly Thing[]) => void
  onChange: (design: CircuitDesign) => void
  /** Opens the sheet that a block shows. */
  onOpenBlock: (id: string) => void
  /** Asks for what a new label, block or text says. */
  onAdd: (what: 'label' | 'block' | 'note') => void
  onUndo: () => void
  onRedo: () => void
}

interface View {
  /** The sheet's position in the top left corner. */
  x: number
  y: number
  /** Pixels for a millimetre. */
  scale: number
}

const [LEAST, MOST] = [0.25, 60]
/** How near a click has to be, in pixels. */
const REACH = 6
/** What was copied, also for another schematic. */
let clip: Clip | null = null

const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]
const isUpright = (pin?: SheetPin): boolean => pin != null && pin.outward[1] !== 0
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const ARROWS: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

type Gesture = { kind: 'pan'; x: number; y: number; view: View } | { kind: 'drag'; things: readonly Thing[]; at: Point } | { kind: 'box'; at: Point; keep: readonly Thing[] } | { kind: 'wire'; at: Point }

export const STATE_OF: Record<Problem['severity'], WorkState> = { error: 'failed', warning: 'needs-you' }

/** What is wrong, beside the place on the drawing. */
function Explained({ problem, at: [x, y], size }: { problem: Problem; at: Point; size: { w: number; h: number } }): React.JSX.Element | null {
  if (x < 0 || y < 0 || x > size.w || y > size.h) return null
  const [isLeft, isAbove] = [x > size.w / 2, y > size.h / 2]
  return (
    <div
      role="note"
      className="pointer-events-none absolute z-10 w-72 rounded-md border border-border bg-bg px-3 py-2 text-sm shadow-lg"
      style={{ [isLeft ? 'right' : 'left']: (isLeft ? size.w - x : x) + 18, [isAbove ? 'bottom' : 'top']: Math.max(8, (isAbove ? size.h - y : y) - 12) }}
    >
      <StateLabel state={STATE_OF[problem.severity]}>{CHECK_RULES[problem.rule].name}</StateLabel>
      <p>{problem.text}</p>
    </div>
  )
}

/** A sheet to draw on, with the mouse or with the keyboard alone. */
export const SheetCanvas = React.forwardRef<CanvasHandle, SheetCanvasProps>(function SheetCanvas({ design, use, selection, problems = [], problem, mode, onMode, onSelect, onChange, onOpenBlock, onAdd, onUndo, onRedo }, ref) {
  const svg = React.useRef<SVGSVGElement>(null)
  const [size, setSize] = React.useState<{ w: number; h: number }>({ w: 800, h: 600 })
  const [view, setView] = React.useState<View | null>(null)
  const [cursor, setCursor] = React.useState<Point>([0, 0])
  const [withKeys, setWithKeys] = React.useState(false)
  const [spoken, setSpoken] = React.useState('')
  const [box, setBox] = React.useState<Box | null>(null)
  const gesture = React.useRef<Gesture | null>(null)
  const isSpaceDown = React.useRef(false)
  const [pointedAt, setPointedAt] = React.useState<Problem | null>(null)
  const sheetId = use.sheet
  const sheet = design.sheets[sheetId]

  const pins = React.useMemo(() => sheetPins(design, sheetId, use.path), [design, sheetId, use.path])
  const ends = React.useMemo(() => endsOn(sheet, design), [sheet, design])
  const avoid = React.useMemo(() => (mode.kind === 'wire' ? avoidOn(sheet, design) : null), [mode.kind, sheet, design])
  const pinAt = (at: Point): SheetPin | undefined => pins.find((pin) => same(pin.at, at))

  // ---- What is seen ----

  const fitted = React.useCallback((): View => {
    const boxes = everything(sheet).flatMap((thing) => boxOfThing(design, sheetId, thing, use.path) ?? [])
    const all = boxOf(boxes.flatMap((b): Point[] => [[b.left, b.top], [b.right, b.bottom]])) ?? { left: 0, top: 0, right: 100, bottom: 75 }
    const { left, top, right, bottom } = grown(all, 8)
    const scale = Math.min(8, Math.max(LEAST, Math.min(size.w / (right - left), size.h / (bottom - top))))
    return { scale, x: (left + right) / 2 - size.w / scale / 2, y: (top + bottom) / 2 - size.h / scale / 2 }
  }, [design, sheet, sheetId, use.path, size])
  const shown = view ?? fitted()
  const { scale } = shown

  React.useLayoutEffect(() => {
    const element = svg.current
    if (element == null) return
    const measure = (): void => {
      const { width, height } = element.getBoundingClientRect()
      if (width > 0 && height > 0) setSize({ w: width, h: height })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // Each sheet starts with all of it in view, and then stays where the person puts it
  React.useEffect(() => {
    setView(fitted())
    setCursor(onGrid([fitted().x + size.w / fitted().scale / 2, fitted().y + size.h / fitted().scale / 2]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetId, use.path, size.w === 800 && size.h === 600])

  const zoomAt = (by: number, [px, py]: Point): void =>
    setView((now) => {
      const from = now ?? shown
      const next = Math.min(MOST, Math.max(LEAST, from.scale * by))
      return { scale: next, x: from.x + px / from.scale - px / next, y: from.y + py / from.scale - py / next }
    })
  const zoomRef = React.useRef(zoomAt)
  zoomRef.current = zoomAt
  React.useEffect(() => {
    const element = svg.current
    // React's own wheel events can't stop the page from scrolling
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const { left, top } = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
      zoomRef.current(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), [e.clientX - left, e.clientY - top])
    }
    element?.addEventListener('wheel', onWheel, { passive: false })
    return () => element?.removeEventListener('wheel', onWheel)
  }, [])

  /** Moves the cursor, and the view along with it. */
  const go = (at: Point): void => {
    setCursor(at)
    const [w, h] = [size.w / scale, size.h / scale]
    const edge = Math.min(w, h) / 10
    const x = at[0] < shown.x + edge ? at[0] - edge : at[0] > shown.x + w - edge ? at[0] + edge - w : shown.x
    const y = at[1] < shown.y + edge ? at[1] - edge : at[1] > shown.y + h - edge ? at[1] + edge - h : shown.y
    if (x !== shown.x || y !== shown.y) setView({ scale, x, y })
  }

  const wireFrom = (pin: SheetPin): void => {
    onMode({ kind: 'wire', corners: [pin.at], firstUp: isUpright(pin) })
    setSpoken(`Wire from ${pin.label}`)
  }
  React.useImperativeHandle(ref, () => ({
    focus: () => svg.current?.focus(),
    fit: () => setView(fitted()),
    zoom: (by) => zoomAt(by, [size.w / 2, size.h / 2]),
    show: (thing) => {
      const found = boxOfThing(design, sheetId, thing, use.path)
      if (found != null) go(onGrid([(found.left + found.right) / 2, (found.top + found.bottom) / 2]))
    },
    goTo: (at) => go(at),
    wireFrom: (pin) => {
      wireFrom(pin)
      setWithKeys(true)
      go(pin.at)
      svg.current?.focus()
    }
  }))

  // ---- What it would become ----

  const by: Point = mode.kind === 'move' ? onGrid(minus(cursor, mode.from)) : [0, 0]
  const [dx, dy] = by
  const moved = React.useMemo(() => (mode.kind === 'move' ? move(design, sheetId, mode.things, [dx, dy]) : null), [mode, design, sheetId, dx, dy])
  const preview = moved ?? design
  const lead = mode.kind === 'wire' && mode.corners.length > 0 && avoid != null ? route(mode.corners[mode.corners.length - 1], cursor, mode.firstUp, avoid) : null
  const ghost = React.useMemo(() => {
    if (mode.kind === 'place') return drawPart(mode.entry.value as PartValue, { ...mode, at: cursor }).marks
    if (mode.kind === 'label') {
      const turn = mode.turn ?? labelTurn(sheet, design, sheetId, cursor)
      return drawLabel({ ...mode.label, at: cursor, turn: turn === 0 ? undefined : turn })
    }
    if (mode.kind === 'block') return addBlock(design, sheetId, mode, cursor).design.sheets[sheetId].blocks.slice(-1).flatMap((block) => drawBlock(block, mode.name))
    return mode.kind === 'note' ? drawNote({ text: mode.text, at: cursor, align: 'left' }) : []
  }, [mode, cursor, design, sheet, sheetId])

  // ---- What a click or Enter does ----

  const added = ({ design: next, things }: Placed): void => {
    onChange(next)
    onSelect(things)
    onMode(SELECT)
  }
  const isBus = mode.kind === 'wire' && mode.isBus === true
  const canConnect = (at: Point): boolean =>
    sheet.buses.some((bus) => isOn(at, bus)) || (!isBus && (ends.some((end) => same(end, at)) || sheet.wires.some((wire) => isOn(at, wire)) || sheet.labels.some((label) => same(label.at, at))))

  function endWire(corners: readonly Point[]): void {
    const { design: next, things } = (isBus ? addBus : addWire)(design, sheetId, corners)
    if (things.length > 0) onChange(next)
    onSelect([])
    onMode(SELECT)
    setSpoken(things.length === 0 ? '' : isBus ? 'Bus added' : `Connected to ${pinAt(corners[corners.length - 1])?.label ?? 'the wire'}`)
  }

  function pick(at: Point): void {
    switch (mode.kind) {
      case 'place':
        return added(placePart(design, sheetId, mode.entry, { at, ...(mode.turn != null ? { turn: mode.turn } : {}), ...(mode.mirror != null ? { mirror: mode.mirror } : {}) }))
      case 'note':
        return added(addNote(design, sheetId, mode.text, at))
      case 'label': {
        const turn = mode.turn ?? labelTurn(sheet, design, sheetId, at)
        return added(addLabel(design, sheetId, { ...mode.label, at, ...(turn != null && turn !== 0 ? { turn } : {}) }))
      }
      case 'block':
        return added(addBlock(design, sheetId, mode, at))
      case 'move': {
        const next = move(design, sheetId, mode.things, onGrid(minus(at, mode.from)))
        if (next !== design) onChange(next)
        return onMode(SELECT)
      }
      case 'wire': {
        const { corners } = mode
        if (corners.length === 0) return onMode({ ...mode, corners: [at], firstUp: isUpright(pinAt(at)) })
        const last = corners[corners.length - 1]
        // Twice on one place ends it in the open
        if (same(last, at)) return corners.length > 1 ? endWire(corners) : onMode(SELECT)
        const line = [...corners, ...route(last, at, mode.firstUp, avoid ?? avoidOn(sheet, design)).slice(1)]
        if (canConnect(at)) return endWire(line)
        const [from, to] = line.slice(-2)
        return onMode({ ...mode, corners: straightened(line), firstUp: from[0] !== to[0] })
      }
      case 'select': {
        const pin = pinAt(at)
        if (pin != null) return wireFrom(pin)
        const thing = thingAt(design, sheetId, at, GRID / 4, use.path)
        if (thing?.startsWith('blocks ') === true && selection.includes(thing)) return onOpenBlock(keyOf(thing))
        return onSelect(thing != null ? [thing] : [])
      }
    }
  }

  // ---- Mouse ----

  const placeOf = (e: React.PointerEvent): Point => {
    const { left, top } = e.currentTarget.getBoundingClientRect()
    return [shown.x + (e.clientX - left) / scale, shown.y + (e.clientY - top) / scale]
  }
  /** An end nearby, or else the grid. */
  const snapped = (at: Point): Point => {
    const near = Math.max(GRID / 2, REACH / scale)
    let [best, far] = [null as Point | null, near]
    for (const end of ends) {
      const d = Math.hypot(end[0] - at[0], end[1] - at[1])
      if (d < far) [best, far] = [end, d]
    }
    return best ?? onGrid(at)
  }

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>): void {
    svg.current?.focus({ preventScroll: true })
    setWithKeys(false)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (e.button !== 0 || isSpaceDown.current) {
      gesture.current = { kind: 'pan', x: e.clientX, y: e.clientY, view: shown }
      return
    }
    const at = placeOf(e)
    const near = snapped(at)
    setCursor(near)
    if (mode.kind !== 'select') return pick(near)
    const pin = !e.shiftKey && Math.hypot(near[0] - at[0], near[1] - at[1]) * scale <= Math.max(REACH, (GRID / 2) * scale) ? pinAt(near) : undefined
    if (pin != null) {
      gesture.current = { kind: 'wire', at: near }
      return wireFrom(pin)
    }
    const thing = thingAt(design, sheetId, at, REACH / scale, use.path)
    if (thing == null) {
      if (!e.shiftKey) onSelect([])
      gesture.current = { kind: 'box', at, keep: e.shiftKey ? selection : [] }
    } else if (e.shiftKey) onSelect(selection.includes(thing) ? selection.filter((t) => t !== thing) : [...selection, thing])
    else {
      const things = selection.includes(thing) ? selection : [thing]
      onSelect(things)
      gesture.current = { kind: 'drag', things, at }
    }
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>): void {
    const now = gesture.current
    if (now?.kind === 'pan') {
      setView({ scale, x: now.view.x - (e.clientX - now.x) / scale, y: now.view.y - (e.clientY - now.y) / scale })
      return
    }
    const at = placeOf(e)
    // While something moves, its distance goes by the grid and its ends don't pull
    const next = mode.kind === 'move' ? at : snapped(at)
    setCursor((before) => (mode.kind === 'move' ? (same(onGrid(minus(before, mode.from)), onGrid(minus(next, mode.from))) ? before : next) : same(before, next) ? before : next))
    if (now?.kind === 'drag' && mode.kind === 'select' && Math.hypot(at[0] - now.at[0], at[1] - now.at[1]) * scale > 4) {
      setCursor(at)
      onMode({ kind: 'move', things: now.things, from: now.at })
    }
    if (now?.kind === 'box') setBox(boxOf([now.at, at]))
  }

  function onPointerUp(e: React.PointerEvent<SVGSVGElement>): void {
    const now = gesture.current
    gesture.current = null
    if (now?.kind === 'drag' && mode.kind === 'move') pick(placeOf(e))
    if (now?.kind === 'wire' && !same(now.at, snapped(placeOf(e)))) pick(snapped(placeOf(e)))
    if (now?.kind === 'box' && box != null) onSelect([...new Set([...now.keep, ...thingsIn(design, sheetId, box, use.path)])])
    setBox(null)
  }

  // ---- Keyboard ----

  const change = (next: CircuitDesign): void => {
    if (next !== design) onChange(next)
  }
  const pasted = (from: Clip, away: Point): void => added(paste(design, sheetId, from, away))

  /** The next part, or the next pin while a wire is drawn. */
  function jump(step: 1 | -1): void {
    const stops =
      mode.kind === 'wire'
        ? pins.map(({ at, label, thing }) => ({ at, label, thing }))
        : [
            ...sheet.parts.map((part) => ({ at: part.at, label: labelOfThing(design, sheetId, `parts ${part.id}`, use.path), thing: `parts ${part.id}` as Thing })),
            ...sheet.blocks.map((block) => ({ at: onGrid([block.at[0] + block.size[0] / 2, block.at[1] + block.size[1] / 2]), label: `Block ${block.name}`, thing: `blocks ${block.id}` as Thing }))
          ]
    if (stops.length === 0) return
    stops.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
    const now = stops.findIndex(({ at, thing }) => (mode.kind === 'wire' ? same(at, cursor) : selection.includes(thing)))
    const next = stops[now < 0 ? (step > 0 ? 0 : stops.length - 1) : (now + step + stops.length) % stops.length]
    go(next.at)
    if (mode.kind !== 'wire') onSelect([next.thing])
    setSpoken(next.label)
  }

  function onCommand(key: string, isShift: boolean): boolean {
    switch (key) {
      case 'z': isShift ? onRedo() : onUndo(); return true
      case 'y': onRedo(); return true
      case 'a': onSelect(everything(sheet)); return true
      case 'c':
      case 'x':
        if (selection.length === 0) return false
        clip = copy(design, sheetId, selection)
        if (key === 'x') change(remove(design, sheetId, selection))
        return true
      case 'v': {
        if (clip == null) return false
        // Its first part goes to the cursor, or else its corner
        const [start] = [...clip.sheet.parts.map((p) => p.at), ...endsOn(clip.sheet, clip), ...clip.sheet.notes.map((n) => n.at), ...clip.sheet.labels.map((l) => l.at)]
        pasted(clip, start != null ? onGrid(minus(cursor, start)) : [2 * GRID, 2 * GRID])
        return true
      }
      case 'd':
        if (selection.length === 0) return false
        pasted(copy(design, sheetId, selection), [4 * GRID, 4 * GRID])
        return true
      default: return false
    }
  }

  function onKey(e: React.KeyboardEvent): boolean {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (e.ctrlKey || e.metaKey) return onCommand(key, e.shiftKey)
    const arrow = ARROWS[key]
    if (arrow != null) {
      const far = GRID * (e.shiftKey ? 8 : 1)
      const at = onGrid([cursor[0] + arrow[0] * far, cursor[1] + arrow[1] * far])
      go(at)
      const thing = thingAt(design, sheetId, at, GRID / 4, use.path)
      setSpoken(pinAt(at)?.label ?? (thing != null ? labelOfThing(design, sheetId, thing, use.path) : 'Empty'))
      return true
    }
    switch (key) {
      case 'Enter': pick(cursor); return true
      case ' ': isSpaceDown.current = true; return true
      case 'Escape':
        if (mode.kind !== 'select') onMode(SELECT)
        else onSelect([])
        gesture.current = null
        setBox(null)
        return true
      case 'w':
        if (mode.kind === 'wire') return true
        onMode({ kind: 'wire', corners: [cursor], firstUp: isUpright(pinAt(cursor)) })
        return true
      case 'b':
        onMode({ kind: 'wire', corners: [cursor], firstUp: false, isBus: true })
        return true
      case 'l': onAdd('label'); return true
      case 's': onAdd('block'); return true
      case 't': onAdd('note'); return true
      case '/':
        if (mode.kind === 'wire') onMode({ ...mode, firstUp: !mode.firstUp })
        return true
      case 'm':
        if (selection.length > 0 && mode.kind === 'select') onMode({ kind: 'move', things: selection, from: cursor })
        return true
      case 'r':
        if (mode.kind === 'place') onMode({ kind: 'place', entry: mode.entry, ...turnedLeft(mode) })
        else if (mode.kind === 'label') onMode({ ...mode, turn: (((mode.turn ?? labelTurn(sheet, design, sheetId, cursor) ?? 0) + 90) % 360) as 0 | 90 | 180 | 270 })
        else if (mode.kind === 'select') change(turnLeft(design, sheetId, selection))
        return true
      case 'x':
      case 'y':
        // Swaps what is on the left and right, or the top and bottom
        if (mode.kind === 'place') onMode({ kind: 'place', entry: mode.entry, ...mirrored(mode, key === 'x' ? 'y' : 'x') })
        else if (mode.kind === 'select') change(mirror(design, sheetId, selection, key === 'x' ? 'y' : 'x'))
        return true
      case 'q':
        if (pinAt(cursor) != null) change(toggle(design, sheetId, 'unused', cursor))
        return true
      case 'n': jump(e.shiftKey ? -1 : 1); return true
      case 'Delete':
      case 'Backspace':
        if (mode.kind === 'wire') onMode(mode.corners.length > 1 ? { ...mode, corners: mode.corners.slice(0, -1) } : SELECT)
        else if (mode.kind === 'select' && selection.length > 0) {
          setSpoken(selection.length === 1 ? `Deleted ${labelOfThing(design, sheetId, selection[0], use.path)}` : `Deleted ${selection.length} things`)
          change(remove(design, sheetId, selection))
        }
        return true
      case '+':
      case '=': zoomAt(1.25, [size.w / 2, size.h / 2]); return true
      case '-': zoomAt(0.8, [size.w / 2, size.h / 2]); return true
      case '0': setView(fitted()); return true
      default: return false
    }
  }

  // ---- Drawing ----

  const thin = 1.5 / scale
  // One that was solved in the meantime is gone
  const told = mode.kind !== 'select' ? undefined : pointedAt != null && problems.includes(pointedAt) ? pointedAt : problem
  const overPin = mode.kind === 'select' || mode.kind === 'wire' ? pinAt(cursor) : undefined
  const chosen = stillThere(preview.sheets[sheetId], mode.kind === 'move' ? mode.things : selection)
  return (
    <div className="relative h-full min-h-0">
      <svg
        ref={svg}
        role="application"
        tabIndex={0}
        aria-label={`Drawing of ${design.name}, ${sheet.name}`}
        className={`absolute inset-0 h-full w-full touch-none select-none bg-floor -outline-offset-2 [&:not(:focus-visible)]:outline-none ${mode.kind === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
        viewBox={`${shown.x} ${shown.y} ${size.w / scale} ${size.h / scale}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onDoubleClick={(e) => {
          const { left, top } = e.currentTarget.getBoundingClientRect()
          const thing = thingAt(design, sheetId, [shown.x + (e.clientX - left) / scale, shown.y + (e.clientY - top) / scale], REACH / scale, use.path)
          if (thing?.startsWith('blocks ') === true) onOpenBlock(keyOf(thing))
        }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (!onKey(e)) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key !== ' ') setWithKeys(true)
        }}
        onKeyUp={(e) => {
          if (e.key === ' ') isSpaceDown.current = false
        }}
        onBlur={() => {
          isSpaceDown.current = false
        }}
      >
        <defs>
          <pattern id="sheet-grid" width={2 * GRID} height={2 * GRID} patternUnits="userSpaceOnUse" x={-GRID} y={-GRID}>
            <circle cx={GRID} cy={GRID} r={1.2 / scale} fill="var(--color-grid-dot)" />
          </pattern>
        </defs>
        {scale > 3 && <rect x={shown.x} y={shown.y} width={size.w / scale} height={size.h / scale} fill="url(#sheet-grid)" />}
        <SheetMarks design={preview} use={use} />
        {chosen.map((thing) => {
          if (/^(wires|buses|taps) /.test(thing)) {
            const line = preview.sheets[sheetId][thing.split(' ')[0] as 'wires' | 'buses' | 'taps'][Number(keyOf(thing))]
            return <polyline key={thing} data-selected={thing} points={line.map((p) => p.join(',')).join(' ')} fill="none" stroke="var(--color-text)" strokeWidth={3.5 / scale} strokeLinejoin="round" />
          }
          const around = boxOfThing(preview, sheetId, thing, use.path)
          if (around == null) return null
          const { left, top, right, bottom } = grown(around, 0.35)
          return <rect key={thing} data-selected={thing} x={left} y={top} width={right - left} height={bottom - top} rx={2 / scale} fill="var(--color-accent-subtle)" stroke="var(--color-text)" strokeWidth={thin} />
        })}
        {problems.map((p, i) => (
          <g key={i} data-problem={p.rule} stroke={WORK_STATE[STATE_OF[p.severity]].lamp} fill="none" onPointerEnter={() => setPointedAt(p)} onPointerLeave={() => setPointedAt(null)}>
            {(p === told ? p.at : p.at.slice(0, 1)).map(([x, y], j) => (
              // Seen through, but still hit by the mouse
              <circle key={j} cx={x} cy={y} r={(p === told ? 11 : 8) / scale} strokeWidth={(p === told ? 3 : 2) / scale} fill="transparent" />
            ))}
          </g>
        ))}
        {ghost.length > 0 && <g opacity={0.6}><Marks marks={ghost} /></g>}
        {mode.kind === 'wire' && mode.corners.length > 0 && (
          <>
            <Marks marks={[drawLine([...mode.corners, ...(lead ?? []).slice(1)], isBus ? 'bus' : 'wire'), ...(canConnect(cursor) ? [drawDot(cursor)] : [])]} />
          </>
        )}
        {overPin != null && <circle cx={overPin.at[0]} cy={overPin.at[1]} r={Math.max(0.7, 5 / scale)} fill="none" stroke="var(--color-text)" strokeWidth={thin} />}
        {(withKeys || (mode.kind !== 'select' && mode.kind !== 'move')) && (
          <path d={`M${cursor[0] - 14 / scale} ${cursor[1]}h${28 / scale}M${cursor[0]} ${cursor[1] - 14 / scale}v${28 / scale}`} stroke="var(--color-text)" strokeWidth={1 / scale} />
        )}
        {box != null && <rect x={box.left} y={box.top} width={box.right - box.left} height={box.bottom - box.top} fill="var(--color-accent-subtle)" stroke="var(--color-text-muted)" strokeWidth={1 / scale} />}
      </svg>
      {told != null && <Explained problem={told} at={[(told.at[0][0] - shown.x) * scale, (told.at[0][1] - shown.y) * scale]} size={size} />}
      <p className="sr-only" aria-live="polite">{spoken}</p>
    </div>
  )
})

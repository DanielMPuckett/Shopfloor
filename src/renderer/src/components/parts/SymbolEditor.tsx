import * as React from 'react'
import { Circle, Minus, Plug, Plus, Redo2, RotateCcwSquare, Scan, Spline, Square, Trash2, Type, Undo2, type LucideIcon } from 'lucide-react'
import { symbolOf } from '@shared/circuit/design'
import { boxOf, drawPart, drawShape, grown, unitLetter, type Box } from '@shared/circuit/draw'
import {
  addPin, addShape, addUnit, boxOfPart, boxOfPiece, changePin, changeShape, CLICKS, FINE, handlesOf, movePieces, nameOfPiece, onFine, pieceAt, pieces, piecesIn, pinOfPiece, pulled, removePieces, shapeFrom, shapeOfPiece, shownIn, turnPieces, unitsIn, withoutSymbol,
  type Drawn, type Piece
} from '@shared/circuit/edit-symbol'
import { onGrid } from '@shared/circuit/edit'
import { GRID, type Point, type SymbolPin } from '@shared/circuit/symbol'
import type { PartValue } from '@shared/item-types'
import { Marks } from '@components/circuit/Marks'
import { useView, type View } from '@components/circuit/use-view'
import type { EditorProps } from '@components/library/entryViews'
import { Button } from '@components/ui/Button'
import { Hint } from '@components/ui/Hint'
import { IconButton } from '@components/ui/IconButton'
import { NativeSelect } from '@components/ui/NativeSelect'

type Mode =
  | { kind: 'select' }
  | { kind: 'pin' }
  | { kind: 'text' }
  | { kind: 'draw'; what: Drawn; clicks: Point[] }
  | { kind: 'move'; from: Point }
  | { kind: 'pull'; handle: number }
type Gesture = { kind: 'pan'; x: number; y: number; view: View } | { kind: 'drag'; at: Point } | { kind: 'box'; at: Point; keep: readonly Piece[] } | { kind: 'draw'; at: Point } | { kind: 'pull' }

const SELECT: Mode = { kind: 'select' }
const REACH = 6
const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]
const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const ARROWS: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

function ArcIcon(props: React.SVGProps<SVGSVGElement>): React.JSX.Element {
  return <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}><path d="M4 18A14 14 0 0 1 20 18" /></svg>
}

const TOOLS: ReadonlyArray<{ key: string; label: string; icon: LucideIcon; mode: Mode; asks: string }> = [
  { key: 'p', label: 'Pin', icon: Plug, mode: { kind: 'pin' }, asks: 'Choose where a wire connects' },
  { key: 'l', label: 'Line', icon: Spline, mode: { kind: 'draw', what: 'line', clicks: [] }, asks: 'Choose the corners, and the last one twice' },
  { key: 'b', label: 'Box', icon: Square, mode: { kind: 'draw', what: 'box', clicks: [] }, asks: 'Choose two corners' },
  { key: 'c', label: 'Circle', icon: Circle, mode: { kind: 'draw', what: 'circle', clicks: [] }, asks: 'Choose the middle, then the edge' },
  { key: 'a', label: 'Arc', icon: ArcIcon as unknown as LucideIcon, mode: { kind: 'draw', what: 'arc', clicks: [] }, asks: 'Choose both ends, then the bend' },
  { key: 't', label: 'Text', icon: Type, mode: { kind: 'text' }, asks: 'Choose a place for the text' }
]
const isTool = (tool: Mode, mode: Mode): boolean => tool.kind === mode.kind && (tool.kind !== 'draw' || (mode.kind === 'draw' && tool.what === mode.what))

const KEYS: ReadonlyArray<[string, string]> = [
  ['Arrows', 'move the cursor, faster with Shift'],
  ['Enter', 'pick or place'],
  ['N', 'next pin or shape'],
  ...TOOLS.map(({ key, label }): [string, string] => [key.toUpperCase(), label.toLowerCase()]),
  ['M', 'move, or pull a corner under the cursor'],
  ['R', 'turn a pin'],
  ['Delete', 'delete'],
  ['Ctrl+Z', 'undo'],
  ['+, −, 0', 'zoom, show all']
]

const TOWARDS: Record<SymbolPin['towards'], string> = { right: 'Left side', left: 'Right side', down: 'Top', up: 'Bottom' }
const MARKS = { inverted: 'Inverted', clock: 'Clock', 'inverted-clock': 'Inverted clock', low: 'Active low' } as const

function Choice({ label, value, options, onChange }: { label: string; value: string; options: Record<string, string>; onChange: (value: string) => void }): React.JSX.Element {
  return (
    <label className="flex items-center gap-2">
      <span className="text-text-muted">{label}</span>
      <NativeSelect className="h-8" value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </NativeSelect>
    </label>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }): React.JSX.Element {
  return <label className="flex items-center gap-2"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
}

const FIELD = 'h-8 rounded-md border border-border bg-bg-raised px-2 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-running'

/** What is chosen, or else the symbol as a whole. */
function Strip({ part, chosen, unit, units, onChange }: { part: PartValue; chosen: readonly Piece[]; unit: number; units: readonly number[]; onChange: (part: PartValue, key?: string) => void }): React.JSX.Element {
  const symbol = symbolOf(part)
  if (chosen.length > 1) return <span>{chosen.length} things selected</span>
  const [piece] = chosen
  const pin = piece != null ? pinOfPiece(symbol, piece) : undefined
  const shape = piece != null ? shapeOfPiece(symbol, piece) : undefined
  const everyUnit = (now: number | undefined, change: (patch: { unit: number | undefined }) => PartValue): React.ReactNode =>
    units.length > 1 && <Check label="On every unit" checked={now == null} onChange={(on) => onChange(change({ unit: on ? undefined : unit }))} />
  if (pin != null) {
    const change = (patch: Partial<SymbolPin>): void => onChange(changePin(part, piece, patch))
    return (
      <>
        <strong className="font-semibold">{nameOfPiece(part, piece)}</strong>
        <Choice label="On the" value={pin.towards} options={TOWARDS} onChange={(towards) => {
          let next = part
          while (pinOfPiece(symbolOf(next), piece)?.towards !== towards) next = turnPieces(next, [piece])
          onChange(next)
        }} />
        <label className="flex items-center gap-2">
          <span className="text-text-muted">Length</span>
          <input type="number" min={0} step={1} className={`${FIELD} w-16`} value={Math.round((pin.length / GRID) * 100) / 100} onChange={(e) => e.target.value !== '' && Number(e.target.value) >= 0 && onChange(changePin(part, piece, { length: Math.min(100, Number(e.target.value)) * GRID }), `length ${piece}`)} />
        </label>
        <Choice label="Mark" value={pin.mark ?? ''} options={{ '': 'None', ...MARKS }} onChange={(mark) => change({ mark: mark === '' ? undefined : (mark as SymbolPin['mark']) })} />
        <Check label="Hidden" checked={pin.hidden === true} onChange={(on) => change({ hidden: on ? true : undefined })} />
        {everyUnit(pin.unit, (patch) => changePin(part, piece, patch))}
      </>
    )
  }
  if (shape != null) {
    return (
      <>
        {shape.kind === 'text' ? (
          <>
            <label className="flex items-center gap-2">
              <span className="text-text-muted">Text</span>
              <input key={piece} autoFocus={shape.text === 'Text'} className={`${FIELD} w-40`} value={shape.text} onFocus={(e) => e.target.select()} onChange={(e) => onChange(changeShape(part, piece, { text: e.target.value }), `text ${piece}`)} />
            </label>
            <Check label="Upright" checked={shape.turn === 90} onChange={(on) => onChange(changeShape(part, piece, { turn: on ? 90 : undefined }))} />
          </>
        ) : (
          <>
            <strong className="font-semibold">{nameOfPiece(part, piece)}</strong>
            <Choice label="Fill" value={shape.fill ?? ''} options={{ '': 'None', paper: 'Light', line: 'Solid' }} onChange={(fill) => onChange(changeShape(part, piece, { fill: fill === '' ? undefined : fill }))} />
          </>
        )}
        {everyUnit(shape.unit, (patch) => changeShape(part, piece, patch))}
      </>
    )
  }
  const hides = (what: 'numbers' | 'names'): boolean => symbol.hide?.includes(what) === true
  const show = (what: 'numbers' | 'names', on: boolean): void => {
    const hide = (['numbers', 'names'] as const).filter((w) => (w === what ? !on : hides(w)))
    const { hide: _, ...rest } = symbol
    onChange({ ...part, symbol: { ...rest, ...(hide.length > 0 ? { hide } : {}) } })
  }
  return (
    <>
      <Check label="Pin numbers" checked={!hides('numbers')} onChange={(on) => show('numbers', on)} />
      <Check label="Pin names" checked={!hides('names')} onChange={(on) => show('names', on)} />
      {part.symbol != null && <Button size="sm" variant="ghost" onClick={() => onChange(withoutSymbol(part))}>Back to the automatic box</Button>}
    </>
  )
}

/** Draws the symbol of a part, with the mouse or with the keyboard alone. */
export function SymbolEditor({ name, value: part, onChange, undo, redo, canUndo, canRedo }: EditorProps<PartValue>): React.JSX.Element {
  const svg = React.useRef<SVGSVGElement>(null)
  const symbol = symbolOf(part)
  const [picked, setPicked] = React.useState<readonly Piece[]>([])
  const [mode, setMode] = React.useState<Mode>(SELECT)
  const [cursor, setCursor] = React.useState<Point>([0, 0])
  const [withKeys, setWithKeys] = React.useState(false)
  const [spoken, setSpoken] = React.useState('')
  const [area, setArea] = React.useState<Box | null>(null)
  const [unitNow, setUnit] = React.useState(1)
  const gesture = React.useRef<Gesture | null>(null)
  const units = [...new Set([...unitsIn(symbol), ...(unitsIn(symbol).length > 0 ? [unitNow] : [])])].sort((a, b) => a - b)
  const unit = units.length > 0 ? unitNow : 1
  // An undo can take away what was selected
  const visible = shownIn(symbol, unit)
  const chosen = picked.filter((piece) => visible.includes(piece))
  const ofUnit = units.length > 1 ? unit : undefined

  const around = React.useCallback((): Box => grown(boxOfPart(part, unit), 2), [part, unit])
  const { size, shown, setView, fitted, zoomAt, placeOf, bringIn } = useView(svg, around, { least: 1, start: 14 })
  const { scale } = shown
  // It must not zoom under the mouse with each change
  React.useEffect(() => {
    setView(fitted())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit, size.w === 800 && size.h === 600])

  const single = chosen.length === 1 ? shapeOfPiece(symbol, chosen[0]) : undefined
  const handles = single != null ? handlesOf(single) : []
  const hasPin = chosen.some((piece) => piece.startsWith('pins '))
  const snap = (at: Point): Point => (mode.kind === 'pin' ? onGrid(at) : onFine(at))
  /** Pins only move from one place for wires to another. */
  const step = (by: Point): Point => (hasPin ? onGrid(by) : onFine(by))

  // ---- What it would become ----

  const preview = React.useMemo((): PartValue => {
    if (mode.kind === 'move') return movePieces(part, chosen, step(minus(cursor, mode.from)))
    if (mode.kind === 'pull' && single != null) {
      const next = pulled(single, mode.handle, onFine(cursor))
      return next != null ? changeShape(part, chosen[0], next) : part
    }
    return part
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, mode, cursor, picked])
  const drawn = React.useMemo(() => {
    const all = symbolOf(preview)
    const hidden = all.pins.filter((p) => p.hidden === true).map(({ hidden: _, ...p }) => p)
    return { marks: drawPart(preview, { at: [0, 0] }, unit).marks, hidden: hidden.length > 0 ? drawPart({ ...preview, symbol: { ...all, shapes: [], pins: hidden } }, { at: [0, 0] }, unit).marks : [] }
  }, [preview, unit])
  const ghost = React.useMemo(() => {
    if (mode.kind === 'draw') {
      const shape = shapeFrom(mode.what, [...mode.clicks, cursor])
      return shape != null ? [drawShape(shape, 'body')] : []
    }
    if (mode.kind === 'text') return [drawShape({ kind: 'text', at: cursor, text: 'Text' }, 'pin-text')]
    if (mode.kind !== 'pin') return []
    const next = addPin(part, cursor, ofUnit)
    const last = symbolOf(next.part).pins.slice(-1)
    return drawPart({ ...next.part, symbol: { shapes: [], pins: last } }, { at: [0, 0] }, unit).marks
  }, [mode, cursor, part, unit, ofUnit])

  // ---- What a click or Enter does ----

  const added = ({ part: next, piece }: { part: PartValue; piece: Piece }): void => {
    onChange(next)
    setPicked([piece])
    setSpoken(`${nameOfPiece(next, piece)} added`)
    setMode(SELECT)
  }
  const finish = (what: Drawn, clicks: readonly Point[]): void => {
    const shape = shapeFrom(what, clicks)
    if (shape != null) added(addShape(part, { ...shape, ...(ofUnit != null ? { unit: ofUnit } : {}) }))
    else setMode(SELECT)
  }

  function pick(at: Point): void {
    switch (mode.kind) {
      case 'pin': return added(addPin(part, onGrid(at), ofUnit))
      case 'text': return added(addShape(part, { kind: 'text', at, text: 'Text', ...(ofUnit != null ? { unit: ofUnit } : {}) }))
      case 'move':
      case 'pull':
        if (preview !== part) onChange(preview)
        return setMode(SELECT)
      case 'draw': {
        const { what, clicks } = mode
        const last = clicks[clicks.length - 1]
        const next = [...clicks, at]
        if (last != null && same(last, at)) return what === 'line' ? finish(what, clicks) : undefined
        if (next.length === CLICKS[what] || (what === 'line' && next.length > 3 && same(next[0], at))) return finish(what, next)
        return setMode({ ...mode, clicks: next })
      }
      case 'select': {
        const piece = pieceAt(symbol, unit, at, FINE / 2)
        setPicked(piece != null ? [piece] : [])
      }
    }
  }

  // ---- Mouse ----

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>): void {
    svg.current?.focus({ preventScroll: true })
    setWithKeys(false)
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (e.button !== 0) {
      gesture.current = { kind: 'pan', x: e.clientX, y: e.clientY, view: shown }
      return
    }
    const at = placeOf(e)
    const near = snap(at)
    setCursor(near)
    if (mode.kind !== 'select') {
      if (mode.kind === 'draw' && mode.clicks.length === 0) gesture.current = { kind: 'draw', at: near }
      return pick(near)
    }
    const handle = handles.findIndex((h) => Math.hypot(h[0] - at[0], h[1] - at[1]) * scale <= REACH)
    if (handle >= 0) {
      setCursor(handles[handle])
      gesture.current = { kind: 'pull' }
      return setMode({ kind: 'pull', handle })
    }
    const piece = pieceAt(symbol, unit, at, REACH / scale)
    if (piece == null) {
      if (!e.shiftKey) setPicked([])
      gesture.current = { kind: 'box', at, keep: e.shiftKey ? chosen : [] }
    } else if (e.shiftKey) setPicked(chosen.includes(piece) ? chosen.filter((p) => p !== piece) : [...chosen, piece])
    else {
      if (!chosen.includes(piece)) setPicked([piece])
      gesture.current = { kind: 'drag', at }
    }
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>): void {
    const now = gesture.current
    if (now?.kind === 'pan') return setView({ scale, x: now.view.x - (e.clientX - now.x) / scale, y: now.view.y - (e.clientY - now.y) / scale })
    const at = placeOf(e)
    const next = mode.kind === 'move' ? at : snap(at)
    setCursor((before) => (same(before, next) ? before : next))
    if (now?.kind === 'drag' && mode.kind === 'select' && Math.hypot(at[0] - now.at[0], at[1] - now.at[1]) * scale > 4) {
      setCursor(at)
      setMode({ kind: 'move', from: now.at })
    }
    if (now?.kind === 'box') setArea(boxOf([now.at, at]))
  }

  function onPointerUp(e: React.PointerEvent<SVGSVGElement>): void {
    const now = gesture.current
    gesture.current = null
    const at = snap(placeOf(e))
    if ((now?.kind === 'drag' && mode.kind === 'move') || now?.kind === 'pull') pick(at)
    // A box or circle can be drawn in one go as well
    if (now?.kind === 'draw' && !same(now.at, at)) pick(at)
    if (now?.kind === 'box' && area != null) setPicked([...new Set([...now.keep, ...piecesIn(symbol, unit, area)])])
    setArea(null)
  }

  // ---- Keyboard ----

  const go = (at: Point): void => {
    setCursor(at)
    bringIn(at)
  }
  const middleOf = (piece: Piece): Point => {
    const pin = pinOfPiece(symbol, piece)
    const box = boxOfPiece(symbol, piece)
    return pin?.at ?? (box != null ? onFine([(box.left + box.right) / 2, (box.top + box.bottom) / 2]) : [0, 0])
  }
  function drop(): void {
    if (chosen.length === 0) return
    setSpoken(chosen.length === 1 ? `Deleted ${nameOfPiece(part, chosen[0])}` : `Deleted ${chosen.length} things`)
    onChange(removePieces(part, chosen))
    setPicked([])
  }
  const start = (next: Mode): void => {
    setMode(isTool(next, mode) ? SELECT : next)
    if (next.kind === 'pin') setCursor(onGrid(cursor))
    setPicked([])
    svg.current?.focus()
  }

  function onKey(e: React.KeyboardEvent): boolean {
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z') e.shiftKey ? redo() : undo()
      else if (key === 'y') redo()
      else if (key === 'a') setPicked(visible)
      else return false
      return true
    }
    if (e.altKey) return false
    const arrow = ARROWS[key]
    if (arrow != null) {
      const far = (mode.kind === 'pin' || (mode.kind === 'move' && hasPin) ? GRID : FINE) * (e.shiftKey ? 8 : 1)
      const at = onFine([cursor[0] + arrow[0] * far, cursor[1] + arrow[1] * far])
      go(at)
      const piece = pieceAt(symbol, unit, at, FINE / 2)
      setSpoken(piece != null ? nameOfPiece(part, piece) : 'Empty')
      return true
    }
    const tool = TOOLS.find((t) => t.key === key)
    if (tool != null) {
      start(tool.mode)
      return true
    }
    switch (key) {
      case 'Enter': pick(cursor); return true
      case 'Escape':
        if (mode.kind !== 'select') setMode(SELECT)
        // Then the key belongs to what is around it
        else if (chosen.length === 0) return false
        else setPicked([])
        gesture.current = null
        setArea(null)
        return true
      case 'm': {
        if (chosen.length === 0 || mode.kind !== 'select') return true
        const handle = handles.findIndex((h) => same(onFine(h), cursor))
        setMode(handle >= 0 ? { kind: 'pull', handle } : { kind: 'move', from: cursor })
        return true
      }
      case 'r': if (hasPin && mode.kind === 'select') onChange(turnPieces(part, chosen)); return true
      case 'n': {
        if (visible.length === 0) return true
        const now = visible.findIndex((piece) => chosen.includes(piece))
        const next = visible[now < 0 ? 0 : (now + (e.shiftKey ? -1 : 1) + visible.length) % visible.length]
        setPicked([next])
        go(middleOf(next))
        setSpoken(nameOfPiece(part, next))
        return true
      }
      case 'Delete':
      case 'Backspace':
        if (mode.kind === 'draw') setMode(mode.clicks.length > 0 ? { ...mode, clicks: mode.clicks.slice(0, -1) } : SELECT)
        else if (mode.kind === 'select') drop()
        return true
      case '+':
      case '=': zoomAt(1.25, [size.w / 2, size.h / 2]); return true
      case '-': zoomAt(0.8, [size.w / 2, size.h / 2]); return true
      case '0': setView(fitted()); return true
      default: return false
    }
  }

  const after = symbolOf(preview)
  const pulls = mode.kind === 'pull' && single != null ? handlesOf(shapeOfPiece(after, chosen[0]) ?? single) : mode.kind === 'select' ? handles : []
  const asks = TOOLS.find((t) => isTool(t.mode, mode))?.asks ?? (mode.kind === 'move' || mode.kind === 'pull' ? 'Choose where it goes' : null)
  return (
    <div className="flex h-full flex-col">
      <div role="toolbar" aria-label="Symbol" className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-3 py-1">
        {TOOLS.map(({ label, icon, mode: tool }) => <IconButton key={label} icon={icon} label={label} aria-pressed={isTool(tool, mode)} onClick={() => start(tool)} />)}
        <span className="mx-1 h-5 border-l border-border" />
        <IconButton icon={RotateCcwSquare} label="Turn" disabled={!hasPin} onClick={() => onChange(turnPieces(part, chosen))} />
        <IconButton icon={Trash2} label="Delete" disabled={chosen.length === 0} onClick={drop} />
        <span className="mx-1 h-5 border-l border-border" />
        <IconButton icon={Undo2} label="Undo" disabled={!canUndo} onClick={undo} />
        <IconButton icon={Redo2} label="Redo" disabled={!canRedo} onClick={redo} />
        <span role="status" className="min-w-0 flex-1 truncate px-3 text-center text-sm">{asks}</span>
        <NativeSelect
          aria-label="Unit"
          className="h-8"
          value={units.length > 0 ? unit : 1}
          onChange={(e) => {
            setPicked([])
            if (e.target.value !== 'new') return setUnit(Number(e.target.value))
            const next = addUnit(part)
            if (next.part !== part) onChange(next.part)
            setUnit(next.unit)
          }}
        >
          {units.length === 0 ? <option value={1}>One unit</option> : units.map((n) => <option key={n} value={n}>Unit {unitLetter(n)}</option>)}
          <option value="new">Add a unit</option>
        </NativeSelect>
        <IconButton icon={Minus} label="Zoom out" onClick={() => zoomAt(0.8, [size.w / 2, size.h / 2])} />
        <IconButton icon={Plus} label="Zoom in" onClick={() => zoomAt(1.25, [size.w / 2, size.h / 2])} />
        <IconButton icon={Scan} label="Show all" onClick={() => setView(fitted())} />
        <Hint label="keys">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            {KEYS.map(([key, what]) => (
              <React.Fragment key={key}>
                <dt className="font-semibold">{key}</dt>
                <dd>{what}</dd>
              </React.Fragment>
            ))}
          </dl>
        </Hint>
      </div>
      <div role="group" aria-label="What is selected" className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-1 text-sm">
        <Strip part={part} chosen={chosen} unit={unit} units={units} onChange={onChange} />
      </div>
      <div className="relative min-h-0 flex-1">
        <svg
          ref={svg}
          role="application"
          tabIndex={0}
          aria-label={`Symbol of ${name || 'the new part'}`}
          className={`absolute inset-0 h-full w-full touch-none select-none bg-floor -outline-offset-2 [&:not(:focus-visible)]:outline-none ${mode.kind === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
          viewBox={`${shown.x} ${shown.y} ${size.w / scale} ${size.h / scale}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (!onKey(e)) return
            e.preventDefault()
            e.stopPropagation()
            setWithKeys(true)
          }}
        >
          <defs>
            <pattern id="symbol-grid" width={GRID} height={GRID} patternUnits="userSpaceOnUse" x={-GRID / 2} y={-GRID / 2}>
              <circle cx={GRID / 2} cy={GRID / 2} r={1.2 / scale} fill="var(--color-grid-dot)" />
            </pattern>
          </defs>
          {scale > 5 && <rect x={shown.x} y={shown.y} width={size.w / scale} height={size.h / scale} fill="url(#symbol-grid)" />}
          <path d={`M${-10 / scale} 0H${10 / scale}M0 ${-10 / scale}V${10 / scale}`} stroke="var(--color-text-muted)" strokeWidth={1 / scale} />
          <Marks marks={drawn.marks} />
          {drawn.hidden.length > 0 && <g opacity={0.4}><Marks marks={drawn.hidden} /></g>}
          {pieces(after).filter((piece) => visible.includes(piece)).map((piece) => {
            const pin = pinOfPiece(after, piece)
            return pin != null && <circle key={piece} cx={pin.at[0]} cy={pin.at[1]} r={3.5 / scale} fill="var(--color-floor)" stroke="var(--color-text-muted)" strokeWidth={1.2 / scale} />
          })}
          {chosen.map((piece) => {
            const box = boxOfPiece(after, piece)
            if (box == null) return null
            const { left, top, right, bottom } = grown(box, 5 / scale)
            return <rect key={piece} data-selected={piece} x={left} y={top} width={right - left} height={bottom - top} rx={2 / scale} fill="var(--color-accent-subtle)" stroke="var(--color-text)" strokeWidth={1.5 / scale} />
          })}
          {pulls.map(([x, y], i) => <rect key={i} data-handle={i} x={x - 4 / scale} y={y - 4 / scale} width={8 / scale} height={8 / scale} fill="var(--color-bg)" stroke="var(--color-text)" strokeWidth={1.5 / scale} />)}
          {ghost.length > 0 && <g opacity={0.6}><Marks marks={ghost} /></g>}
          {(withKeys || (mode.kind !== 'select' && mode.kind !== 'move')) && (
            <path d={`M${cursor[0] - 14 / scale} ${cursor[1]}h${28 / scale}M${cursor[0]} ${cursor[1] - 14 / scale}v${28 / scale}`} stroke="var(--color-text)" strokeWidth={1 / scale} />
          )}
          {area != null && <rect x={area.left} y={area.top} width={area.right - area.left} height={area.bottom - area.top} fill="var(--color-accent-subtle)" stroke="var(--color-text-muted)" strokeWidth={1 / scale} />}
        </svg>
        <p className="sr-only" aria-live="polite">{spoken}</p>
      </div>
    </div>
  )
}

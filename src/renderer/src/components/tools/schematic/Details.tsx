import * as React from 'react'
import { SendItem } from '@components/tools/SendItem'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { StateLabel } from '@components/ui/StateLabel'
import { Textarea } from '@components/ui/Textarea'
import { pinsOf, refAt, symbolOf, unitAt, type CircuitDesign, type PlacedPart, type SheetUse } from '@shared/circuit/design'
import { plainText, unitLetter } from '@shared/circuit/draw'
import { changeNote, changePart, keyOf, labelOfThing, updatePart, type SheetPin, type Thing } from '@shared/circuit/edit'
import { circuitItem, findNets, isReal, netPins, type Net } from '@shared/circuit/nets'
import type { Point } from '@shared/circuit/symbol'
import type { AttachedFrom } from '@shared/item-types'
import type { KeptEntry, LibraryEntry } from '@shared/library/kinds'

export interface DetailsProps {
  projectId: string
  file: string
  design: CircuitDesign
  use: SheetUse
  selection: readonly Thing[]
  entries: readonly LibraryEntry[]
  onChange: (design: CircuitDesign, key?: string) => void
  onSelect: (thing: Thing) => void
  onWire: (pin: SheetPin) => void
  onEditPart: (entry: LibraryEntry) => void
}

const from = (): AttachedFrom => ({ tool: 'Schematic editor', madeBy: 'you', at: new Date().toISOString() })
const same = (a: Point, b: Point): boolean => a[0] === b[0] && a[1] === b[1]

/** What is selected, or else the whole schematic. */
export function Details(props: DetailsProps): React.JSX.Element {
  const { design, use, selection } = props
  // Typing and dragging go first
  const settled = React.useDeferredValue(design)
  const nets = React.useMemo(() => findNets(settled), [settled])
  const sheet = design.sheets[use.sheet]
  const [thing] = selection
  if (selection.length > 1) return <p className="p-4 text-sm">{selection.length} things selected</p>
  if (thing?.startsWith('parts ')) {
    const part = sheet.parts.find((p) => p.id === keyOf(thing))
    if (part != null) return <PartDetails key={part.id} {...props} part={part} nets={nets} settled={settled} />
  }
  if (thing?.startsWith('wires ')) {
    const net = nets.find((n) => n.on.some((on) => on.use.path === use.path && on.island.wires.includes(Number(keyOf(thing)))))
    return <WireDetails {...props} net={net} design={settled} />
  }
  if (thing?.startsWith('notes ')) {
    const index = Number(keyOf(thing))
    return (
      <div className="p-4">
        <Textarea label="Note" rows={6} value={sheet.notes[index]?.text ?? ''} onChange={(e) => props.onChange(changeNote(design, use.sheet, index, e.target.value), thing)} />
      </div>
    )
  }
  if (thing != null) return <p className="p-4 text-sm">{labelOfThing(design, use.sheet, thing, use.path)}</p>
  return <WholeDetails {...props} />
}

function PartDetails({ projectId, design, settled, use, part, nets, entries, onChange, onWire, onEditPart }: DetailsProps & { part: PlacedPart; nets: Net[]; settled: CircuitDesign }): React.JSX.Element {
  const kept = design.library.part[part.part]
  const { value } = kept
  const ref = refAt(part, use.path)
  const unit = unitAt(part, use.path)
  const change = (patch: Partial<PlacedPart>, key?: string): void => onChange(changePart(design, use.sheet, part.id, patch), key != null ? `${part.id} ${key}` : undefined)
  const units = [...new Set(symbolOf(value).pins.flatMap((pin) => pin.unit ?? []))].sort((a, b) => a - b)
  const inLibrary = entries.find((entry) => entry.id === part.part && entry.draft == null)
  const newer = inLibrary != null && inLibrary.version > kept.version ? inLibrary : undefined
  const unused = design.sheets[use.sheet].unused
  const others = (at: Point): { name: string; named: boolean; pins: string[] } | null => {
    const net = nets.find((n) => n.on.some((on) => on.use.path === use.path && on.island.pins.some((p) => p.part.id === part.id && same(p.at, at))))
    if (net == null) return null
    const pins = netPins(net, settled).filter((p) => p.ref !== ref).map((p) => `${p.ref} pin ${p.pin}`)
    return pins.length > 0 || net.named ? { name: net.name, named: net.named, pins } : null
  }
  const setRef = (next: string): void => {
    const uses = part.uses?.[use.path]
    change(uses != null ? { uses: { ...part.uses, [use.path]: { ...uses, ref: next } } } : { ref: next }, 'ref')
  }
  return (
    <div className="flex flex-col gap-4 p-4">
      <h2 className="text-lg font-semibold">{kept.name}</h2>
      {newer != null && (
        <div className="flex items-center justify-between gap-3 border-y border-border py-2 text-sm">
          <StateLabel state="needs-you">Changed in the library</StateLabel>
          <Button size="sm" variant="secondary" onClick={() => onChange(updatePart(design, newer))}>Update</Button>
        </div>
      )}
      <div className="grid grid-cols-[6rem_1fr] gap-3">
        {value.supply == null && <Input label="Label" value={ref ?? ''} onChange={(e) => setRef(e.target.value)} />}
        <Input label="Value" className={value.supply != null ? 'col-span-2' : undefined} value={part.value ?? value.value ?? ''} onChange={(e) => change({ value: e.target.value }, 'value')} />
      </div>
      {units.length > 1 && (
        <Select
          label="Unit"
          value={String(unit)}
          options={units.map((n) => ({ value: String(n), label: unitLetter(n) }))}
          onValueChange={(next) => {
            const uses = part.uses?.[use.path]
            change(uses != null ? { uses: { ...part.uses, [use.path]: { ...uses, unit: Number(next) } } } : { unit: Number(next) })
          }}
        />
      )}
      {value.supply == null && <Input label="Footprint" value={part.footprint ?? ''} onChange={(e) => change({ footprint: e.target.value === '' ? undefined : e.target.value }, 'footprint')} />}
      <section aria-label="Pins">
        <h3 className="mb-1 text-xs text-text-muted">Pins</h3>
        <ul className="divide-y divide-border border-y border-border">
          {pinsOf(part, value, unit).map(({ pin, drawn, at }, i) => {
            const net = others(at)
            const name = plainText(pin.name)
            const label = `${ref ?? kept.name} pin ${pin.number}`
            return (
              <li key={i} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="tabular-nums">{pin.number}</span> {name}
                  <span className="block truncate text-xs text-text-muted" title={net?.pins.join(', ')}>
                    {net != null ? [...(net.named ? [net.name] : []), ...net.pins].join(', ') : unused.some((p) => same(p, at)) ? 'Left open' : 'Not connected'}
                  </span>
                </span>
                <Button size="sm" variant="ghost" aria-label={`Wire from ${label}`} onClick={() => onWire({ thing: `parts ${part.id}`, label, at, isUpright: (drawn.towards === 'up' || drawn.towards === 'down') !== (part.turn === 90 || part.turn === 270) })}>Wire</Button>
              </li>
            )
          })}
        </ul>
      </section>
      <div className="flex flex-wrap gap-2">
        {inLibrary != null && inLibrary.place !== 'built-in' && <Button size="sm" variant="secondary" onClick={() => onEditPart(inLibrary)}>Edit part</Button>}
        <SendItem projectId={projectId} currentToolId="schematic-editor" source={{ name: kept.name, type: 'part', item: { type: 'part', value: { id: part.part, name: kept.name, version: kept.version, ...value } }, from: from() }} />
      </div>
    </div>
  )
}

function WireDetails({ net, design }: DetailsProps & { net?: Net }): React.JSX.Element {
  const pins = net != null ? netPins(net, design) : []
  return (
    <div className="p-4">
      <h2 className="text-lg font-semibold">{net?.named === true ? net.name : 'Wire'}</h2>
      {pins.length === 0 ? <p className="mt-2 text-sm text-text-muted">Not connected</p> : (
        <ul className="mt-3 divide-y divide-border border-y border-border">
          {pins.map(({ ref, pin }) => <li key={`${ref} ${pin}`} className="py-1.5 text-sm">{ref} pin {pin}</li>)}
        </ul>
      )}
    </div>
  )
}

function WholeDetails({ projectId, file, design, use, onChange, onSelect }: DetailsProps): React.JSX.Element {
  const parts = design.sheets[use.sheet].parts
    .filter((part) => isReal(refAt(part, use.path), design.library.part[part.part].value))
    .map((part) => ({ part, ref: refAt(part, use.path) ?? '' }))
    .sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }))
  return (
    <div className="flex flex-col gap-4 p-4">
      <Input label="Name" value={design.name} onChange={(e) => e.target.value !== '' && onChange({ ...design, name: e.target.value }, 'name')} />
      <p className="break-all font-mono text-xs text-text-muted">{file}</p>
      <section aria-label="Parts">
        <h3 className="mb-1 text-xs text-text-muted">{parts.length === 0 ? 'No parts yet' : `Parts, ${parts.length}`}</h3>
        {parts.length > 0 && (
          <ul className="divide-y divide-border border-y border-border">
            {parts.map(({ part, ref }) => (
              <li key={part.id}>
                <button type="button" className="flex w-full gap-3 py-1.5 text-left text-sm -outline-offset-2 hover:bg-accent-subtle" onClick={() => onSelect(`parts ${part.id}`)}>
                  <span className="w-12 shrink-0 font-semibold">{ref}</span>
                  <span className="min-w-0 truncate">{part.value ?? design.library.part[part.part].value.value ?? design.library.part[part.part].name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {parts.length > 0 && <SendCircuit projectId={projectId} design={design} file={file} />}
    </div>
  )
}

function SendCircuit({ projectId, design, file }: { projectId: string; design: CircuitDesign; file: string }): React.JSX.Element {
  const item = React.useMemo(() => circuitItem(design, { path: file }), [design, file])
  return <div><SendItem projectId={projectId} currentToolId="schematic-editor" source={{ name: design.name, type: 'circuit', item: { type: 'circuit', value: item }, from: from() }} /></div>
}

/** A part that was sent here, as an entry that can be placed. */
export function entryFromItem(value: Record<string, unknown>): KeptEntry {
  const { id, name, version, ...rest } = value
  return { kind: 'part', id: String(id), name: String(name), version: Number(version), value: rest }
}

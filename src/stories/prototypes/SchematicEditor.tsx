import * as React from 'react'
import { Ellipsis, Plus } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Dialog, DialogContent } from '@components/ui/Dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import type { WorkItem } from '@components/items/ItemChip'
import { ResultBar } from '@components/tools/ResultBar'
import { SendToMenu } from '@components/tools/SendToMenu'
import { ToolFrame } from '@components/tools/ToolFrame'
import type { ToolInfo } from '@components/tools/toolInfo'
import { CIRCUIT, TOOLS } from './data'
import { PartEditor } from './PartEditor'
import { PartSymbol, symbolSize } from './PartSymbol'
import { blankPart, BUILT_IN, copyOf, NETS, openPins, samePart, useParts, wrongPins, type PartDefinition, type PartsState, type PlacedPart } from './parts'

export type SchematicStage = 'missing-part' | 'checking' | 'passed'

export interface SchematicEditorProps {
  workingOn?: WorkItem
  onOpenWorkingOn?: () => void
  stage: SchematicStage
  onPlace: () => void
  onUndo: () => void
  sentTo?: string
  onSend: (item: WorkItem, tool: ToolInfo) => void
  onOpenSentTo?: () => void
  /** The user's own parts. Kept by the caller when they must survive leaving the tool. */
  parts?: PartsState
}

interface Part {
  id: string
  name: string
  value: string
  x: number
  y: number
  w: number
  h: number
  note: string
}

const PARTS: Part[] = [
  { id: 'J1', name: 'USB power', value: '5 V', x: 40, y: 90, w: 90, h: 100, note: 'Brings in 5 V.' },
  { id: 'U1', name: 'Regulator', value: '3.3 V, 600 mA', x: 210, y: 90, w: 120, h: 80, note: 'Turns 5 V into 3.3 V for everything else.' },
  { id: 'U2', name: 'Wi-Fi module', value: 'Microcontroller', x: 580, y: 70, w: 150, h: 200, note: 'Draws short, large bursts of current each time it sends over Wi-Fi.' },
  { id: 'U3', name: 'Air sensor', value: 'Temperature, humidity', x: 330, y: 300, w: 140, h: 90, note: 'Talks to the module over two wires.' }
]

const NOT_CONNECTED = 'Not connected'
const NET_OPTIONS = [NOT_CONNECTED, ...NETS].map((value) => ({ value, label: value }))

const wire = { fill: 'none', stroke: 'var(--color-text-muted)', strokeWidth: 2 } as const

function Capacitor({ x, label, value, ghost = false, isNew = false }: { x: number; label: string; value: string; ghost?: boolean; isNew?: boolean }): React.JSX.Element {
  const colour = ghost ? 'var(--color-needs-you)' : isNew ? 'var(--color-done)' : 'var(--color-text)'
  return (
    <g stroke={colour} strokeWidth={2.5} strokeDasharray={ghost ? '4 4' : undefined} fill="none">
      <path d={`M${x} 110 V150 M${x - 16} 150 H${x + 16} M${x - 16} 160 H${x + 16} M${x} 160 V220`} />
      <g stroke="none" fill={ghost ? 'var(--color-warning)' : 'var(--color-text)'} className="text-xs">
        <text x={x + 24} y={152} fontWeight={600}>{label}</text>
        <text x={x + 24} y={169} fill={ghost ? 'var(--color-warning)' : 'var(--color-text-muted)'}>{value}</text>
      </g>
    </g>
  )
}

function Ground({ x, y }: { x: number; y: number }): React.JSX.Element {
  return <path d={`M${x - 11} ${y} H${x + 11} M${x - 7} ${y + 5} H${x + 7} M${x - 3} ${y + 10} H${x + 3}`} {...wire} />
}

/** Placed parts go in rows below the original circuit. */
function layOut(placed: PlacedPart[]): { at: { placed: PlacedPart; x: number; y: number }[]; bottom: number } {
  let x = 110
  let y = 470
  let rowHeight = 0
  const at = placed.map((p) => {
    const { w, h } = symbolSize(p.part)
    if (x > 110 && x + w > 690) {
      x = 110
      y += rowHeight + 70
      rowHeight = 0
    }
    const spot = { placed: p, x, y }
    x += w + 180
    rowHeight = Math.max(rowHeight, h)
    return spot
  })
  return { at, bottom: placed.length === 0 ? 430 : y + rowHeight + 40 }
}

function Drawing({ stage, placed, selected, onSelect }: { stage: SchematicStage; placed: PlacedPart[]; selected: string; onSelect: (id: string) => void }): React.JSX.Element {
  const { at, bottom } = layOut(placed)
  return (
    <svg viewBox={`0 0 780 ${bottom}`} className="h-full w-full min-w-3xl p-4" role="group" aria-label="Greenhouse node schematic">
      {/* Supply wires */}
      <path d="M130 110 H210 M330 110 H580" {...wire} />
      <text x={150} y={102} className="text-2xs" fill="var(--color-text-muted)">5 V</text>
      <text x={530} y={102} className="text-2xs" fill="var(--color-text-muted)">3.3 V</text>
      {/* Grounds */}
      <path d="M130 170 H150 V220 M270 170 V220 M580 250 H556 V290 M400 390 V404" {...wire} />
      <Ground x={150} y={220} /><Ground x={270} y={220} /><Ground x={556} y={290} /><Ground x={400} y={404} />
      <Ground x={375} y={220} /><Ground x={470} y={220} />
      {/* Sensor supply and its two data wires */}
      <path d="M345 110 V300" {...wire} />
      <path d="M470 325 H620 V270 M470 355 H660 V270" {...wire} />
      <text x={500} y={318} className="text-2xs" fill="var(--color-text-muted)">Clock</text>
      <text x={500} y={373} className="text-2xs" fill="var(--color-text-muted)">Data</text>
      <circle cx={345} cy={110} r={4} fill="var(--color-text-muted)" />
      <circle cx={375} cy={110} r={4} fill="var(--color-text-muted)" />
      <Capacitor x={375} label="C1" value="1 µF" />
      <g className={stage === 'checking' ? 'animate-lamp' : undefined}>
        <Capacitor x={470} label={stage === 'missing-part' ? 'Needs' : 'C2'} value="10 µF" ghost={stage === 'missing-part'} isNew={stage !== 'missing-part'} />
      </g>
      {stage !== 'missing-part' && <circle cx={470} cy={110} r={4} fill="var(--color-done)" />}
      {PARTS.map((p) => (
        <g
          key={p.id}
          role="button"
          tabIndex={0}
          aria-label={`${p.id}, ${p.name}`}
          aria-pressed={p.id === selected}
          className="cursor-pointer"
          onClick={() => onSelect(p.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect(p.id)
            }
          }}
        >
          <rect
            x={p.x} y={p.y} width={p.w} height={p.h} rx={3}
            fill="var(--color-node)"
            stroke={p.id === selected ? 'var(--color-text)' : 'var(--color-waiting)'}
            strokeWidth={p.id === selected ? 3 : 1.5}
          />
          <text x={p.x + p.w / 2} y={p.y + p.h / 2 - 2} textAnchor="middle" className="text-xs" fontWeight={600} fill="var(--color-text)">{p.name}</text>
          <text x={p.x + p.w / 2} y={p.y + p.h / 2 + 16} textAnchor="middle" className="text-2xs" fill="var(--color-text-muted)">{p.id}</text>
        </g>
      ))}
      {at.map(({ placed: p, x, y }) => (
        <PartSymbol key={p.id} part={p.part} label={p.id} x={x} y={y} nets={p.nets} selected={p.id === selected} onSelect={() => onSelect(p.id)} />
      ))}
    </svg>
  )
}

function PlacedDetails({ placed, parts, onUpdated, onRemoved, onSend }: { placed: PlacedPart; parts: PartsState; onUpdated: (id: string) => void; onRemoved: () => void; onSend: SchematicEditorProps['onSend'] }): React.JSX.Element {
  const { part } = placed
  const latest = parts.mine.find((p) => p.id === part.id)
  return (
    <div className="p-4">
      <h2 className="text-lg font-semibold">{part.name}</h2>
      <p className="text-sm text-text-muted">{placed.id}{part.value !== '' && `, ${part.value}`}</p>
      {latest != null && !samePart(latest, part) && (
        <div className="mt-3 flex items-center justify-between gap-3 border-y border-border py-2 text-sm">
          This part was changed after it was placed.
          <Button size="sm" variant="secondary" onClick={() => onUpdated(parts.update(placed.id))}>Update</Button>
        </div>
      )}
      <h3 className="mt-5 text-sm text-text-muted">Connections</h3>
      <ul className="mt-1.5 flex flex-col gap-2">
        {part.pins.map((pin) => (
          <li key={pin.id} className="grid grid-cols-[1fr_9rem] items-center gap-3 text-sm">
            <span>{pin.number}. {pin.name}</span>
            <Select
              ariaLabel={`Connect ${pin.name}`}
              value={placed.nets[pin.id] ?? NOT_CONNECTED}
              onValueChange={(v) => parts.connect(placed.id, pin.id, v === NOT_CONNECTED ? null : v)}
              options={NET_OPTIONS}
            />
          </li>
        ))}
      </ul>
      <div className="mt-6 flex gap-2">
        <SendToMenu item={{ id: `part-${part.id}`, type: 'part', name: part.name, origin: { tool: 'Schematic editor', madeBy: 'you', at: '10:46' } }} tools={TOOLS} currentToolId="schematic" onSend={onSend} />
        <Button size="sm" variant="ghost" onClick={() => { parts.takeOff(placed.id); onRemoved() }}>Remove</Button>
      </div>
    </div>
  )
}

export function SchematicEditor({ workingOn, onOpenWorkingOn, stage, onPlace, onUndo, sentTo, onSend, onOpenSentTo, parts: kept }: SchematicEditorProps): React.JSX.Element {
  const own = useParts()
  const parts = kept ?? own
  const [selectedId, setSelectedId] = React.useState('U2')
  const [search, setSearch] = React.useState('')
  const { draft: editing, setDraft: setEditing } = parts
  const newPartRef = React.useRef<HTMLButtonElement>(null)
  const wasEditing = React.useRef(editing != null)
  const [deleting, setDeleting] = React.useState<PartDefinition | null>(null)
  const selectedPlaced = parts.placed.find((p) => p.id === selectedId)
  const selected = PARTS.find((p) => p.id === selectedId) ?? PARTS[2]
  const matches = (name: string): boolean => name.toLowerCase().includes(search.trim().toLowerCase())
  const mine = parts.mine.filter((p) => matches(p.name))
  const builtIn = BUILT_IN.filter((p) => matches(p.name))
  const showCapacitor = matches('Capacitor 10 µF')
  const usedAs = deleting == null ? [] : parts.placed.filter((p) => p.part.id === deleting.id).map((p) => p.id)

  React.useEffect(() => {
    // The part editor's buttons are gone, so keyboard users continue from the parts library
    if (wasEditing.current && editing == null) newPartRef.current?.focus()
    wasEditing.current = editing != null
  }, [editing])

  function closeDelete(): void {
    setDeleting(null)
    setTimeout(() => newPartRef.current?.focus(), 50)
  }

  if (editing != null) {
    return (
      <PartEditor
        part={editing}
        onChange={setEditing}
        others={[...parts.mine, ...BUILT_IN]}
        onCancel={() => setEditing(null)}
        onSave={(part) => {
          parts.save(part)
          setEditing(null)
        }}
      />
    )
  }

  const open = openPins(parts.placed)
  const wrong = wrongPins(parts.placed)
  const connections = 22 + parts.placed.reduce((sum, p) => sum + Object.keys(p.nets).length, 0)

  function result(): React.JSX.Element {
    if (stage === 'missing-part') return <ResultBar state="needs-you" reason="The Wi-Fi module's 3.3 V supply has 1 µF next to it. This design's rule asks for at least 10 µF." />
    if (stage === 'checking') return <ResultBar state="running" reason={`Checking ${connections} connections.`} />
    if (wrong.length > 0) {
      const { part, pin } = wrong[0]
      return <ResultBar state="failed" reason={`${pin.name} on ${part.id} is on ${part.nets[pin.id]}. ${pin.kind === 'Ground' ? 'It belongs on ground.' : pin.kind === 'Output' ? 'An output needs a signal, such as Data.' : 'It needs a supply voltage.'}`} />
    }
    if (open.length > 0) {
      const { part } = open[0]
      const count = open.filter((o) => o.part.id === part.id).length
      return (
        <ResultBar state="needs-you" reason={`${part.part.name} (${part.id}) has ${count} ${count === 1 ? 'pin' : 'pins'} not connected.`}>
          {selectedId !== part.id && <Button size="sm" onClick={() => setSelectedId(part.id)}>Open</Button>}
        </ResultBar>
      )
    }
    return (
      <ResultBar state="done" reason={`${connections} connections checked, no wiring errors. The 3.3 V supply now has 11 µF.`}>
        {sentTo != null && <Button variant="link" size="sm" onClick={onOpenSentTo}>Sent to {sentTo}</Button>}
        <SendToMenu item={CIRCUIT} tools={TOOLS} currentToolId="schematic" onSend={onSend} variant={sentTo == null ? 'primary' : 'secondary'} />
      </ResultBar>
    )
  }

  const row = (part: PartDefinition, isMine: boolean): React.JSX.Element => (
    <li key={part.id} className="flex items-center justify-between gap-2 border-b border-border py-2 pl-4 pr-2 first:border-t">
      <span className="min-w-0 text-sm">
        {part.name}
        <span className="block truncate text-xs text-text-muted">{part.value || `${part.pins.length} pins`}</span>
      </span>
      <span className="flex shrink-0 items-center">
        <Button size="sm" variant="ghost" aria-label={`Place ${part.name}`} onClick={() => setSelectedId(parts.place(part))}>Place</Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`More for ${part.name}`} className="grid size-8 place-items-center rounded-md text-text-muted hover:bg-accent-subtle hover:text-text">
              <Ellipsis size={16} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {isMine && <DropdownMenuItem onSelect={() => setEditing(part)}>Edit</DropdownMenuItem>}
            <DropdownMenuItem onSelect={() => setEditing(copyOf(part))}>Make a copy</DropdownMenuItem>
            {isMine && <DropdownMenuItem onSelect={() => setDeleting(part)}>Delete</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
    </li>
  )

  return (
    <>
      <ToolFrame
        name="Schematic editor"
        canvas
        workingOn={workingOn}
        onOpenWorkingOn={onOpenWorkingOn}
        actions={stage === 'passed' && sentTo == null ? <Button variant="ghost" size="sm" onClick={onUndo}>Undo capacitor</Button> : undefined}
        history={[
          ...(stage === 'passed' ? [{ at: '10:47', text: 'Wiring check passed' }, { at: '10:46', text: 'Placed C2, 10 µF' }] : []),
          { at: '10:45', text: 'Opened Greenhouse node, sheet 1' }
        ]}
        result={result()}
        sideLabel="Parts library"
        side={
          <div>
            <div className="flex flex-col gap-2 p-3">
              <Button ref={newPartRef} variant="secondary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setEditing(blankPart())}>New part</Button>
              <Input type="search" aria-label="Search parts" placeholder="Search parts" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
            </div>
            {mine.length > 0 && (
              <>
                <h2 className="px-4 pb-1.5 text-xs text-text-muted">Your parts</h2>
                <ul className="mb-4">{mine.map((p) => row(p, true))}</ul>
              </>
            )}
            {(showCapacitor || builtIn.length > 0) && (
              <>
                <h2 className="px-4 pb-1.5 text-xs text-text-muted">Built in</h2>
                <ul>
                  {showCapacitor && (
                    <li className="flex items-center justify-between gap-2 border-y border-border px-4 py-2 text-sm">
                      <span>
                        Capacitor 10 µF
                        {stage === 'missing-part' && <span className="block text-xs text-warning">Fixes the supply</span>}
                      </span>
                      {stage === 'missing-part' && <Button size="sm" aria-label="Place Capacitor 10 µF" onClick={onPlace}>Place</Button>}
                    </li>
                  )}
                  {builtIn.map((p) => row(p, false))}
                </ul>
              </>
            )}
            {mine.length === 0 && builtIn.length === 0 && !showCapacitor && <p className="px-4 py-3 text-sm text-text-muted">No parts match “{search}”. You can make it with New part.</p>}
          </div>
        }
        detailsLabel="Selected part"
        details={
          selectedPlaced != null ? (
            <PlacedDetails placed={selectedPlaced} parts={parts} onUpdated={setSelectedId} onRemoved={() => setSelectedId('U2')} onSend={onSend} />
          ) : (
            <div className="p-4">
              <h2 className="text-lg font-semibold">{selected.name}</h2>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-text-muted">Label</dt><dd>{selected.id}</dd>
                <dt className="text-text-muted">Value</dt><dd>{selected.value}</dd>
              </dl>
              <p className="mt-3 text-sm">{selected.note}</p>
            </div>
          )
        }
      >
        <Drawing stage={stage} placed={parts.placed} selected={selectedPlaced?.id ?? selected.id} onSelect={setSelectedId} />
      </ToolFrame>
      <Dialog open={deleting != null} onOpenChange={(next) => !next && closeDelete()}>
        <DialogContent
          size="sm"
          title={`Delete ${deleting?.name ?? 'part'}?`}
          footer={
            <>
              <Button variant="ghost" size="sm" onClick={closeDelete}>Keep it</Button>
              <Button size="sm" onClick={() => { if (deleting != null) parts.remove(deleting.id); closeDelete() }}>Delete part</Button>
            </>
          }
        >
          <p className="text-sm">{usedAs.length > 0 ? `It is used in this drawing as ${usedAs.join(', ')}. The drawing keeps its own copy.` : 'No drawing uses it.'}</p>
        </DialogContent>
      </Dialog>
    </>
  )
}

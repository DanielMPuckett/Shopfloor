import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import type { WorkItem } from '@components/items/ItemChip'
import { ResultBar } from '@components/tools/ResultBar'
import { SendToMenu } from '@components/tools/SendToMenu'
import { ToolFrame } from '@components/tools/ToolFrame'
import type { ToolInfo } from '@components/tools/toolInfo'
import { CIRCUIT, TOOLS } from './data'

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

const LIBRARY = [
  { id: 'cap10', name: 'Capacitor 10 µF', fits: true },
  { id: 'cap01', name: 'Capacitor 0.1 µF', fits: false },
  { id: 'res10', name: 'Resistor 10 kΩ', fits: false },
  { id: 'led', name: 'LED, green', fits: false },
  { id: 'button', name: 'Push button', fits: false }
]

const wire = { fill: 'none', stroke: 'var(--color-text-muted)', strokeWidth: 2 } as const

function Capacitor({ x, label, value, ghost = false, isNew = false }: { x: number; label: string; value: string; ghost?: boolean; isNew?: boolean }): React.JSX.Element {
  const colour = ghost ? 'var(--color-needs-you)' : isNew ? 'var(--color-done)' : 'var(--color-text)'
  return (
    <g stroke={colour} strokeWidth={2.5} strokeDasharray={ghost ? '4 4' : undefined} fill="none">
      <path d={`M${x} 110 V150 M${x - 16} 150 H${x + 16} M${x - 16} 160 H${x + 16} M${x} 160 V220`} />
      <g stroke="none" fill={ghost ? 'var(--color-warning)' : 'var(--color-text)'} fontSize={14}>
        <text x={x + 24} y={152} fontWeight={600}>{label}</text>
        <text x={x + 24} y={169} fill={ghost ? 'var(--color-warning)' : 'var(--color-text-muted)'}>{value}</text>
      </g>
    </g>
  )
}

function Ground({ x, y }: { x: number; y: number }): React.JSX.Element {
  return <path d={`M${x - 11} ${y} H${x + 11} M${x - 7} ${y + 5} H${x + 7} M${x - 3} ${y + 10} H${x + 3}`} {...wire} />
}

function Drawing({ stage, selected, onSelect }: { stage: SchematicStage; selected: string; onSelect: (id: string) => void }): React.JSX.Element {
  return (
    <svg viewBox="0 0 780 430" className="h-full w-full p-4" role="group" aria-label="Greenhouse node schematic">
      {/* Supply wires */}
      <path d="M130 110 H210 M330 110 H580" {...wire} />
      <text x={150} y={102} fontSize={13} fill="var(--color-text-muted)">5 V</text>
      <text x={530} y={102} fontSize={13} fill="var(--color-text-muted)">3.3 V</text>
      {/* Grounds */}
      <path d="M130 170 H150 V220 M270 170 V220 M580 250 H556 V290 M400 390 V404" {...wire} />
      <Ground x={150} y={220} /><Ground x={270} y={220} /><Ground x={556} y={290} /><Ground x={400} y={404} />
      <Ground x={375} y={220} /><Ground x={470} y={220} />
      {/* Sensor supply and its two data wires */}
      <path d="M345 110 V300" {...wire} />
      <path d="M470 325 H620 V270 M470 355 H660 V270" {...wire} />
      <text x={500} y={318} fontSize={13} fill="var(--color-text-muted)">Clock</text>
      <text x={500} y={373} fontSize={13} fill="var(--color-text-muted)">Data</text>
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
          <text x={p.x + p.w / 2} y={p.y + p.h / 2 - 2} textAnchor="middle" fontSize={15} fontWeight={600} fill="var(--color-text)">{p.name}</text>
          <text x={p.x + p.w / 2} y={p.y + p.h / 2 + 16} textAnchor="middle" fontSize={13} fill="var(--color-text-muted)">{p.id}</text>
        </g>
      ))}
    </svg>
  )
}

export function SchematicEditor({ workingOn, onOpenWorkingOn, stage, onPlace, onUndo, sentTo, onSend, onOpenSentTo }: SchematicEditorProps): React.JSX.Element {
  const [selectedId, setSelectedId] = React.useState('U2')
  const [search, setSearch] = React.useState('')
  const selected = PARTS.find((p) => p.id === selectedId) ?? PARTS[0]
  const parts = LIBRARY.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))

  const result = {
    'missing-part': (
      <ResultBar state="needs-you" reason="The Wi-Fi module's 3.3 V supply has 1 µF next to it. This design's rule asks for at least 10 µF." />
    ),
    checking: <ResultBar state="running" reason="Checking 22 connections." />,
    passed: (
      <ResultBar state="done" reason="22 connections checked, no wiring errors. The 3.3 V supply now has 11 µF.">
        {sentTo == null ? (
          <SendToMenu item={CIRCUIT} tools={TOOLS} currentToolId="schematic" onSend={onSend} variant="primary" />
        ) : (
          <Button variant="link" size="sm" onClick={onOpenSentTo}>Sent to {sentTo}</Button>
        )}
      </ResultBar>
    )
  }[stage]

  return (
    <ToolFrame
      name="Schematic editor"
      canvas
      workingOn={workingOn}
      onOpenWorkingOn={onOpenWorkingOn}
      actions={stage === 'passed' && sentTo == null ? <Button variant="ghost" size="sm" onClick={onUndo}>Undo</Button> : undefined}
      history={[
        ...(stage === 'passed' ? [{ at: '10:47', text: 'Wiring check passed' }, { at: '10:46', text: 'Placed C2, 10 µF' }] : []),
        { at: '10:45', text: 'Opened Greenhouse node, sheet 1' }
      ]}
      result={result}
      sideLabel="Parts library"
      side={
        <div>
          <div className="p-3">
            <Input type="search" aria-label="Search parts" placeholder="Search parts" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
          </div>
          <ul>
            {parts.map((p) => {
              const suggested = p.fits && stage === 'missing-part'
              return (
                <li key={p.id} className="flex items-center justify-between gap-2 border-b border-border px-4 py-2 first:border-t">
                  <span className="text-sm">
                    {p.name}
                    {suggested && <span className="block text-xs text-warning">Fixes the supply</span>}
                  </span>
                  {suggested && <Button size="sm" onClick={onPlace}>Place</Button>}
                </li>
              )
            })}
          </ul>
          {parts.length === 0 && <p className="px-4 py-3 text-sm text-text-muted">No parts match “{search}”.</p>}
        </div>
      }
      detailsLabel="Selected part"
      details={
        <div className="p-4">
          <h2 className="text-lg font-semibold">{selected.name}</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-text-muted">Label</dt><dd>{selected.id}</dd>
            <dt className="text-text-muted">Value</dt><dd>{selected.value}</dd>
          </dl>
          <p className="mt-3 text-sm">{selected.note}</p>
        </div>
      }
    >
      <Drawing stage={stage} selected={selected.id} onSelect={setSelectedId} />
    </ToolFrame>
  )
}

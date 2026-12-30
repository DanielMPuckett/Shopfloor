import * as React from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { StateLabel } from '@components/ui/StateLabel'
import { cn } from '@renderer/lib/utils'
import type { Field } from '@shared/capture/decode'
import { expressionFor } from '@shared/capture/filter'
import type { ShownLayer, ShownPacket } from '@shared/capture/read-packet'

/** Bytes that a layer or a field takes up. */
export interface Part {
  source: number
  at: number
  length: number
}
const isSame = (a: Part | null, b: Part): boolean => a?.source === b.source && a.at === b.at && a.length === b.length

/** The field with the fewest bytes that has this one, or else its layer. */
export function partAt({ layers }: ShownPacket, source: number, at: number): Part | null {
  let best: Part | null = null
  const look = (part: Part): void => {
    if (part.source === source && part.length > 0 && at >= part.at && at < part.at + part.length && (best == null || part.length <= best.length)) best = part
  }
  const inside = (fields: readonly Field[]): void => {
    for (const f of fields) {
      look({ source, at: f.at, length: f.length })
      inside(f.inside ?? [])
    }
  }
  for (const layer of layers) {
    if (layer.source !== source) continue
    look({ source, at: layer.at, length: layer.end - layer.at })
    inside(layer.fields)
  }
  return best
}

const shown = ({ value, text }: Field): string => text ?? (value === true ? 'Yes' : value === false ? 'No' : String(value))

interface Choosing {
  selected: Part | null
  onSelect: (part: Part) => void
  /** Gets an expression that finds the packets with the same value. */
  onFilter: (expression: string) => void
}

function Fields({ fields, source, selected, onSelect, onFilter }: { fields: readonly Field[]; source: number } & Choosing): React.JSX.Element {
  return (
    <ul>
      {fields.map((f, i) => {
        const part = { source, at: f.at, length: f.length }
        const expression = isSame(selected, part) ? expressionFor(f) : null
        return (
          <li key={i}>
            <button
              type="button"
              title={f.id}
              aria-pressed={isSame(selected, part)}
              onClick={() => onSelect(part)}
              className="flex w-full gap-3 rounded-sm px-1.5 py-0.5 text-left hover:bg-accent-subtle aria-pressed:bg-accent-subtle"
            >
              <span className="w-28 shrink-0 text-text-muted">{f.label}</span>
              <span className="min-w-0 break-words">{shown(f)}</span>
            </button>
            {expression != null && <Button size="sm" variant="link" className="h-auto px-1.5 py-0.5" title={expression} onClick={() => onFilter(expression)}>Find packets with this</Button>}
            {f.inside != null && f.inside.length > 0 && <div className="ml-2 border-l border-border pl-2"><Fields fields={f.inside} source={source} selected={selected} onSelect={onSelect} onFilter={onFilter} /></div>}
          </li>
        )
      })}
    </ul>
  )
}

function LayerPart({ layer, isOpen, selected, onSelect, onFilter }: { layer: ShownLayer; isOpen: boolean } & Choosing): React.JSX.Element {
  const [open, setOpen] = React.useState(isOpen)
  const part = { source: layer.source, at: layer.at, length: layer.end - layer.at }
  return (
    <li className="border-b border-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          onSelect(part)
        }}
        className={cn('flex w-full items-center gap-2 px-4 py-2 text-left -outline-offset-2 hover:bg-accent-subtle', isSame(selected, part) && 'bg-accent-subtle')}
      >
        <ChevronRight size={14} aria-hidden="true" className={cn('shrink-0 text-text-muted', open && 'rotate-90')} />
        <span className="font-semibold">{layer.name}</span>
        <span className="min-w-0 flex-1 truncate text-right text-xs text-text-muted">{layer.info}</span>
      </button>
      {open && <div className="px-3 pb-3"><Fields fields={layer.fields} source={layer.source} selected={selected} onSelect={onSelect} onFilter={onFilter} /></div>}
    </li>
  )
}

/** What is in one packet, from the network card up to the program. */
export function PacketDetails({ packet, selected, onSelect, onFilter }: { packet: ShownPacket } & Choosing): React.JSX.Element {
  const about: Array<[string, string]> = [
    ['Time', `${packet.time.toFixed(6)} s`],
    ...(packet.at != null ? [['Clock', clock(packet.at)] as [string, string]] : []),
    ['From', packet.from],
    ['To', packet.to],
    ['Protocol', packet.protocol],
    ['Size', `${packet.length.toLocaleString('en-US')} bytes`],
    ...(packet.card != null ? [['Card', packet.card] as [string, string]] : [])
  ]
  return (
    <div className="text-sm">
      <div className="border-b border-border p-4">
        <h2 className="text-lg font-semibold">Packet {packet.no}</h2>
        <p className="mt-0.5 break-words">{packet.info}</p>
        {packet.problems.map((p) => <p key={p} className="mt-1"><StateLabel state="needs-you" className="whitespace-normal">{p}</StateLabel></p>)}
        {packet.comments.map((c, i) => <p key={i} className="mt-2 whitespace-pre-wrap border-l-2 border-border pl-2">{c}</p>)}
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {about.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-text-muted">{k}</dt>
              <dd className="break-words">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
      </div>
      <ul aria-label="Layers">
        {packet.layers.map((layer, i) => <LayerPart key={`${packet.no}-${i}`} layer={layer} isOpen={i === packet.layers.length - 1} selected={selected} onSelect={onSelect} onFilter={onFilter} />)}
      </ul>
    </div>
  )
}

/** The person's own time, with all digits that the file has. */
function clock(nanoseconds: string): string {
  const at = BigInt(nanoseconds)
  const date = new Date(Number(at / 1_000_000n))
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour12: false })}.${String(at % 1_000_000_000n).padStart(9, '0').slice(0, 6)}`
}

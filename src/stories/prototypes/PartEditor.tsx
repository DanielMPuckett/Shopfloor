import * as React from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'
import { ResultBar } from '@components/tools/ResultBar'
import { ToolFrame } from '@components/tools/ToolFrame'
import { newId, partProblem, PIN_KINDS, type PartDefinition, type Pin, type PinKind, type PinSide } from './parts'
import { PartSymbol, symbolSize } from './PartSymbol'

const options = (values: readonly string[]): { value: string; label: string }[] => values.map((value) => ({ value, label: value }))

export interface PartEditorProps {
  start: PartDefinition
  others: PartDefinition[]
  onSave: (part: PartDefinition) => void
  onCancel: () => void
}

/** Makes or changes one part. The symbol is drawn from the pins, so there is nothing to draw by hand. */
export function PartEditor({ start, others, onSave, onCancel }: PartEditorProps): React.JSX.Element {
  const [part, setPart] = React.useState(start)
  const problem = partProblem(part, others)
  const { w, h } = symbolSize(part)
  const change = (patch: Partial<PartDefinition>): void => setPart((p) => ({ ...p, ...patch }))
  const changePin = (id: string, patch: Partial<Pin>): void => change({ pins: part.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)) })

  function addPin(): void {
    const highest = Math.max(0, ...part.pins.map((p) => Number(p.number) || 0))
    const left = part.pins.filter((p) => p.side === 'Left').length
    const side: PinSide = left <= part.pins.length - left ? 'Left' : 'Right'
    change({ pins: [...part.pins, { id: newId(), number: String(highest + 1), name: '', kind: 'Input', side }] })
  }

  return (
    <ToolFrame
      name={others.some((o) => o.id === part.id) ? 'Edit part' : 'New part'}
      canvas
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
          <Button size="sm" disabled={problem != null} onClick={() => onSave(part)}>Save part</Button>
        </>
      }
      result={problem != null ? <ResultBar state="needs-you" reason={problem} /> : <ResultBar state="waiting" reason={`Not saved yet. ${part.pins.length} ${part.pins.length === 1 ? 'pin' : 'pins'}, nothing missing.`} />}
      detailsLabel="Part details"
      details={
        <form className="flex flex-col gap-4 p-4" onSubmit={(e) => e.preventDefault()}>
          <Input id="part-name" label="Name" autoFocus value={part.name} placeholder="Soil sensor" onChange={(e) => change({ name: e.target.value })} />
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <Input id="part-value" label="Value" value={part.value} placeholder="Capacitive" onChange={(e) => change({ value: e.target.value })} />
            <Input id="part-prefix" label="Label" value={part.prefix} maxLength={3} onChange={(e) => change({ prefix: e.target.value })} />
          </div>
          <Select label="Save in" value={part.savedIn} onValueChange={(v) => change({ savedIn: v as PartDefinition['savedIn'] })} options={options(['This project', 'All my projects'])} />
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Pins</legend>
            <ol className="flex flex-col gap-3">
              {part.pins.map((pin) => (
                <li key={pin.id} className="grid grid-cols-[3.25rem_1fr_2rem] gap-x-2 gap-y-1.5 border-t border-border pt-3">
                  <Input id={`${pin.id}-number`} aria-label="Pin number" value={pin.number} onChange={(e) => changePin(pin.id, { number: e.target.value })} />
                  <Input id={`${pin.id}-name`} aria-label={`Name of pin ${pin.number}`} placeholder="Pin name" value={pin.name} onChange={(e) => changePin(pin.id, { name: e.target.value })} />
                  <button type="button" aria-label={`Remove pin ${pin.number}`} className="grid place-items-center rounded-md text-text-muted hover:bg-accent-subtle hover:text-text" onClick={() => change({ pins: part.pins.filter((p) => p.id !== pin.id) })}>
                    <X size={16} aria-hidden="true" />
                  </button>
                  <div className="col-span-2 col-start-2 grid grid-cols-2 gap-2">
                    <Select ariaLabel={`Kind of pin ${pin.number}`} value={pin.kind} onValueChange={(v) => changePin(pin.id, { kind: v as PinKind })} options={options(PIN_KINDS)} />
                    <Select ariaLabel={`Side of pin ${pin.number}`} value={pin.side} onValueChange={(v) => changePin(pin.id, { side: v as PinSide })} options={options(['Left', 'Right'])} />
                  </div>
                </li>
              ))}
            </ol>
            <Button variant="secondary" size="sm" className="mt-3" leftIcon={<Plus size={14} />} onClick={addPin}>Add pin</Button>
          </fieldset>
          <p className="text-xs text-text-muted">The footprint and simulation model can be added later, in the Board layout editor and the Circuit simulator.</p>
        </form>
      }
    >
      <svg viewBox={`0 0 ${Math.max(420, w + 200)} ${Math.max(300, h + 160)}`} className="h-full w-full p-4" role="img" aria-label={`Symbol of ${part.name || 'the new part'}`}>
        <PartSymbol part={part} label={`${part.prefix.toUpperCase()}?`} x={(Math.max(420, w + 200) - w) / 2} y={(Math.max(300, h + 160) - h) / 2} />
      </svg>
    </ToolFrame>
  )
}

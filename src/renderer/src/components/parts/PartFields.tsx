import * as React from 'react'
import { Plus, X } from 'lucide-react'
import { nextPinNumber, withPins } from '@shared/circuit/edit-symbol'
import type { PartPin, PartValue } from '@shared/item-types'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'

const PIN_KINDS: Record<PartPin['kind'], string> = {
  input: 'Input',
  output: 'Output',
  bidirectional: 'Both ways',
  passive: 'Passive',
  'power-in': 'Power in',
  'power-out': 'Power out',
  'tri-state': 'Tri-state',
  'open-collector': 'Open collector',
  'open-emitter': 'Open emitter',
  'not-connected': 'Never connected',
  free: 'Free',
  unspecified: 'Not known'
}
const OPTIONS = Object.entries(PIN_KINDS).map(([value, label]) => ({ value, label }))

/** The fields of a part, besides its name. */
export function PartFields({ value: part, onChange }: { value: PartValue; onChange: (part: PartValue, key?: string) => void }): React.JSX.Element {
  const change = (patch: Partial<PartValue>): void => onChange({ ...part, ...patch }, Object.keys(patch).join())
  const changePin = (index: number, patch: Partial<PartPin>): void =>
    onChange(withPins(part, part.pins.map((pin, i) => (i === index ? { ...pin, ...patch } : pin))), `pin ${index} ${Object.keys(patch).join()}`)
  return (
    <>
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <Input label="Value" value={part.value ?? ''} onChange={(e) => change({ value: e.target.value === '' ? undefined : e.target.value })} />
        <Input label="Letters" value={part.prefix ?? ''} maxLength={4} onChange={(e) => change({ prefix: e.target.value === '' ? undefined : e.target.value })} />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Pins</legend>
        <ol className="flex flex-col gap-3">
          {part.pins.map((pin, i) => (
            <li key={i} className="grid grid-cols-[3.25rem_1fr_2rem] gap-x-2 gap-y-1.5 border-t border-border pt-3">
              <Input aria-label={`Number of pin ${i + 1}`} value={pin.number} onChange={(e) => changePin(i, { number: e.target.value })} />
              <Input aria-label={`Name of pin ${i + 1}`} placeholder="Pin name" value={pin.name} onChange={(e) => changePin(i, { name: e.target.value })} />
              <button
                type="button"
                aria-label={`Remove pin ${i + 1}`}
                className="grid place-items-center rounded-md text-text-muted hover:bg-accent-subtle hover:text-text"
                onClick={() => onChange(withPins(part, part.pins.filter((_, at) => at !== i)))}
              >
                <X size={16} aria-hidden="true" />
              </button>
              <Select className="col-start-2" ariaLabel={`Kind of pin ${i + 1}`} value={pin.kind} onValueChange={(kind) => changePin(i, { kind: kind as PartPin['kind'] })} options={OPTIONS} />
            </li>
          ))}
        </ol>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="mt-3"
          leftIcon={<Plus size={14} />}
          onClick={() => onChange(withPins(part, [...part.pins, { number: nextPinNumber(part.pins), name: '', kind: 'passive' }]))}
        >
          Add pin
        </Button>
      </fieldset>
    </>
  )
}

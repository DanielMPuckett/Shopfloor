import * as React from 'react'
import { Input } from '@components/ui/Input'
import { NativeSelect } from '@components/ui/NativeSelect'
import type { BoardField, FieldValue } from '@shared/board'

export type FieldValues = Record<string, FieldValue | null>

/** The fields of a task, to fill in. */
export function FieldInputs({ fields, values, onChange }: { fields: readonly BoardField[]; values: FieldValues; onChange: (values: FieldValues) => void }): React.JSX.Element {
  const id = React.useId()
  return (
    <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
      {fields.map((field) => {
        const value = values[field.id] ?? null
        const set = (next: FieldValue | null): void => onChange({ ...values, [field.id]: next })
        if (field.kind === 'labels') {
          const chosen = Array.isArray(value) ? value : []
          return (
            <fieldset key={field.id} className="col-span-full">
              <legend className="text-sm font-medium">{field.name}</legend>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
                {field.options.map((option) => (
                  <label key={option} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" className="accent-accent" checked={chosen.includes(option)} onChange={(e) => set(field.options.filter((o) => (o === option ? e.target.checked : chosen.includes(o))))} />
                    {option}
                  </label>
                ))}
              </div>
            </fieldset>
          )
        }
        if (field.kind === 'choice') {
          return (
            <div key={field.id} className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-${field.id}`} className="text-sm font-medium">{field.name}</label>
              <NativeSelect id={`${id}-${field.id}`} value={String(value ?? '')} onChange={(e) => set(e.target.value === '' ? null : e.target.value)}>
                <option value="">None</option>
                {field.options.map((option) => <option key={option}>{option}</option>)}
              </NativeSelect>
            </div>
          )
        }
        return (
          <Input
            key={field.id}
            label={field.name}
            type={field.kind}
            {...(field.kind === 'number' ? { step: 'any' } : {})}
            value={String(value ?? '')}
            onChange={(e) => set(e.target.value === '' ? null : field.kind === 'number' ? Number(e.target.value) : e.target.value)}
          />
        )
      })}
    </div>
  )
}

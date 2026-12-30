import * as React from 'react'
import { optionProblem, type ToolOption, type ToolOptions } from '@shared/tools'
import { Input } from '../ui/Input'

/** The settings of a tool's action. */
export function ToolOptionFields({
  options = [],
  values,
  onChange
}: {
  options?: readonly ToolOption[]
  values: ToolOptions
  onChange: (values: ToolOptions) => void
}): React.JSX.Element | null {
  if (options.length === 0) return null
  return (
    <div className="mb-4 flex flex-col gap-3">
      {options.map((option) => {
        const set = (value: string | true | undefined): void => {
          const { [option.name]: _, ...rest } = values
          onChange(value === undefined || value === '' ? rest : { ...rest, [option.name]: value })
        }
        if (option.kind === 'flag') {
          return (
            <label key={option.name} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={values[option.name] != null}
                onChange={(e) => set(e.target.checked || undefined)}
                className="size-4 accent-accent"
              />
              {option.summary}
            </label>
          )
        }
        return <OptionText key={option.name} option={option} value={String(values[option.name] ?? '')} onChange={set} />
      })}
    </div>
  )
}

/** Text that can't be part of a command is kept here, with the reason, until it is right. */
function OptionText({ option, value, onChange }: { option: ToolOption; value: string; onChange: (value: string) => void }): React.JSX.Element {
  const [refused, setRefused] = React.useState<string | null>(null)
  const problem = refused != null ? optionProblem(refused) : null
  return (
    <Input
      label={option.required === true ? option.summary : `${option.summary} (optional)`}
      type={option.kind === 'number' ? 'number' : 'text'}
      value={refused ?? value}
      error={problem ?? undefined}
      onChange={(e) => {
        const text = e.target.value
        const bad = optionProblem(text) != null
        setRefused(bad ? text : null)
        if (!bad) onChange(text)
      }}
    />
  )
}

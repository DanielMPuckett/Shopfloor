import * as React from 'react'
import { Hint } from '../ui/Hint'

/** A labelled setting. With `group`, for a setting that has several controls. */
export function FieldRow({
  label,
  group,
  hint,
  children
}: {
  label: string
  group?: boolean
  /** Explains the setting behind a question mark. Only with `group`: a label cannot hold a button. */
  hint?: string
  children: React.ReactNode
}): React.JSX.Element {
  if (group !== true) {
    return (
      <label className="mb-4 block">
        <span className="mb-1 block text-xs font-medium text-text-muted">{label}</span>
        {children}
      </label>
    )
  }
  return (
    <fieldset className="mb-4 min-w-0">
      <legend className="mb-1 text-xs font-medium text-text-muted">
        {label}
        {hint != null && <Hint label={label.toLowerCase()}>{hint}</Hint>}
      </legend>
      {children}
    </fieldset>
  )
}

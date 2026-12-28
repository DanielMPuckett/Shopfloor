import * as React from 'react'

/** A labelled setting. With `group`, for a setting that has several controls. */
export function FieldRow({ label, group, children }: { label: string; group?: boolean; children: React.ReactNode }): React.JSX.Element {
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
      <legend className="mb-1 text-xs font-medium text-text-muted">{label}</legend>
      {children}
    </fieldset>
  )
}

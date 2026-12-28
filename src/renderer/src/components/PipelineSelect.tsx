import * as React from 'react'
import { Select } from '@components/ui/Select'
import type { PipelineChoice } from '@renderer/lib/use-pipeline-choice'

export function PipelineSelect({ choice, disabled }: { choice: PipelineChoice; disabled?: boolean }): React.JSX.Element {
  return (
    <Select
      ariaLabel="Pipeline"
      value={choice.name}
      onValueChange={choice.choose}
      disabled={disabled}
      options={choice.names.map((name) => ({ value: name, label: `${name} pipeline` }))}
    />
  )
}

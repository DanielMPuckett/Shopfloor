import * as React from 'react'
import type { EvaluationProviderGroup } from '@shared/ipc-types'
import { Input } from '../ui/Input'
import { Select, type SelectGroup } from '../ui/Select'

const TYPE_ANOTHER = 'type-another'

/** The models that can be used right now, by provider. Any other can be typed. */
export function ModelPicker({ value, onChange }: { value: string; onChange: (model: string) => void }): React.JSX.Element {
  const [groups, setGroups] = React.useState<EvaluationProviderGroup[] | null>(null)
  const [typing, setTyping] = React.useState(false)

  React.useEffect(() => {
    let current = true
    window.shopfloor.providers
      .listEvaluationModels()
      .then((found) => { if (current) setGroups(found) })
      .catch(() => { if (current) setGroups([]) })
    return () => {
      current = false
    }
  }, [])

  const listed = groups?.some((g) => g.models.some((m) => m.id === value)) === true
  const options: SelectGroup[] = (groups ?? []).map((g) => ({
    label: g.label,
    options: g.models.map((m) => ({ value: m.id, label: m.label }))
  }))
  if (value !== '' && !listed) {
    options.unshift({ label: groups == null ? 'Chosen' : 'Not available right now', options: [{ value, label: value }] })
  }
  options.push({ label: 'Other', options: [{ value: TYPE_ANOTHER, label: 'Type another…' }] })

  return (
    <div className="flex flex-col gap-2">
      <Select
        ariaLabel="Model"
        placeholder="Choose a model"
        value={typing ? TYPE_ANOTHER : value}
        groups={options}
        onValueChange={(next) => {
          setTyping(next === TYPE_ANOTHER)
          if (next !== TYPE_ANOTHER) onChange(next)
        }}
      />
      {typing && (
        <Input
          autoFocus
          aria-label="Model name"
          placeholder="ollama/model or anthropic/model"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  )
}

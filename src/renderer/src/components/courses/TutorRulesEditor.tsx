import * as React from 'react'
import { Plus, X } from 'lucide-react'
import type { TutorRuleInput, TutorRuleTier } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import { Select } from '@components/ui/Select'

const TIERS: Array<{ value: TutorRuleTier; label: string }> = [
  { value: 'locked', label: 'Always' },
  { value: 'overridable', label: 'Unless the learner says otherwise' },
  { value: 'recommended', label: 'Recommended' }
]

export interface TutorRulesEditorProps {
  rules: TutorRuleInput[]
  onChange: (rules: TutorRuleInput[]) => void
}

/** How the tutor behaves in a course. That it never writes the graded files is built in, and not a rule here. */
export function TutorRulesEditor({ rules, onChange }: TutorRulesEditorProps): React.JSX.Element {
  const change = (i: number, patch: Partial<TutorRuleInput>): void => onChange(rules.map((r, at) => (at === i ? { ...r, ...patch } : r)))
  return (
    <div>
      <ul className="divide-y divide-border">
        {rules.map((rule, i) => (
          <li key={i} className="flex items-center gap-2 py-2">
            <div className="flex-1">
              <Input aria-label={`Rule ${i + 1}`} value={rule.label} onChange={(e) => change(i, { label: e.target.value })} />
            </div>
            <Select
              className="w-60"
              ariaLabel={`How strict rule ${i + 1} is`}
              value={rule.tier}
              options={TIERS}
              onValueChange={(tier) => change(i, { tier: tier as TutorRuleTier })}
            />
            <Button variant="ghost" size="icon" aria-label={`Remove rule ${i + 1}`} onClick={() => onChange(rules.filter((_, at) => at !== i))}>
              <X size={14} />
            </Button>
          </li>
        ))}
      </ul>
      <Button
        variant="outline"
        size="sm"
        className="mt-2"
        leftIcon={<Plus size={14} />}
        onClick={() => onChange([...rules, { tier: 'recommended', label: '' }])}
      >
        Add rule
      </Button>
    </div>
  )
}

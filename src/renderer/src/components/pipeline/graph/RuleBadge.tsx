import type * as React from 'react'
import { Lock, Unlock, Flag } from 'lucide-react'
import type { Rule, RuleTier } from '@shared/pipeline-types'

const TIER: Record<RuleTier, { icon: typeof Lock; look: string }> = {
  locked: { icon: Lock, look: 'border-2 border-text bg-bg-subtle' },
  overridable: { icon: Unlock, look: 'border border-dashed border-text-muted' },
  recommended: { icon: Flag, look: 'border border-dotted border-text-muted opacity-85' }
}

export function RuleBadge({ rule }: { rule: Rule }): React.JSX.Element {
  const { icon: Icon, look } = TIER[rule.tier]
  return (
    <div className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs ${look}`}>
      <Icon size={12} aria-hidden="true" />
      <span>{ruleText(rule)}</span>
    </div>
  )
}

/** Short enough to stand under a step. The step's settings have the whole sentence. */
function ruleText(rule: Rule): string {
  if (rule.kind === 'judgment-call') return 'A person accepts it'
  const { condition } = rule
  return condition?.source === 'grade' ? `${condition.dimension} ${condition.threshold} or better` : 'Must not fail'
}

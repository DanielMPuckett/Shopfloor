import React, { useEffect, useState } from 'react'
import { Lock, Unlock, Flag, Plus, X, ShieldAlert, MessageCircleOff } from 'lucide-react'
import type { TutorRule, TutorRuleTier } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M6-07 — the real tutor-rules panel, from TutorRulesEditor.stories.tsx.
// `governanceScope` is deliberately absent (developer-resolved open
// question: drop it entirely, don't grey it out). The "reactive-only"
// banner and the "Built-in guardrail" row are both fixed, non-editable UI —
// neither is backed by a row in `ruleSetId`'s rule set.
// ---------------------------------------------------------------------------

const TIER_META: Record<TutorRuleTier, { Icon: typeof Lock; label: string }> = {
  locked: { Icon: Lock, label: 'Locked' },
  overridable: { Icon: Unlock, label: 'Overridable' },
  recommended: { Icon: Flag, label: 'Recommended' }
}

function tierStyle(tier: TutorRuleTier): React.CSSProperties {
  return tier === 'locked'
    ? { border: '2px solid var(--color-text)' }
    : tier === 'overridable'
      ? { border: '1px dashed var(--color-text-faint)' }
      : { border: '1px dotted var(--color-text-faint)', opacity: 0.85 }
}

interface EditableRule {
  id: string
  tier: TutorRuleTier
  label: string
}

function RuleRow({
  rule,
  onChange,
  onRemove
}: {
  rule: EditableRule
  onChange: (rule: EditableRule) => void
  onRemove: () => void
}): React.JSX.Element {
  const Icon = TIER_META[rule.tier].Icon
  return (
    <div className="flex items-center gap-2.5 py-2 border-b" style={{ borderColor: 'var(--color-border)' }}>
      <span
        className="inline-flex items-center gap-1 text-[11.5px] rounded px-2 py-0.5"
        style={tierStyle(rule.tier)}
      >
        <Icon size={11} /> {TIER_META[rule.tier].label}
      </span>
      <select
        value={rule.tier}
        onChange={(e) => onChange({ ...rule, tier: e.target.value as TutorRuleTier })}
        className="text-xs rounded px-1 py-0.5"
        style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)' }}
        aria-label="Rule tier"
      >
        {Object.entries(TIER_META).map(([k, m]) => (
          <option key={k} value={k}>
            {m.label}
          </option>
        ))}
      </select>
      <input
        value={rule.label}
        onChange={(e) => onChange({ ...rule, label: e.target.value })}
        className="flex-1 text-sm px-2 py-1 rounded"
        style={{ backgroundColor: 'var(--color-bg)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
        aria-label="Rule description"
      />
      <button type="button" onClick={onRemove} aria-label={`Remove rule: ${rule.label}`}>
        <X size={14} />
      </button>
    </div>
  )
}

export interface TutorRulesEditorProps {
  ruleSetId: string | null
  /** Called with a freshly-minted ruleSetId the first time the author adds a rule to an empty/null set. */
  onEnsureRuleSetId: () => string
  rules: TutorRule[]
  onSave: (ruleSetId: string, rules: Array<{ tier: TutorRuleTier; label: string }>) => void
}

export function TutorRulesEditor({
  ruleSetId,
  onEnsureRuleSetId,
  rules,
  onSave
}: TutorRulesEditorProps): React.JSX.Element {
  const [draft, setDraft] = useState<EditableRule[]>(rules)

  useEffect(() => {
    setDraft(rules)
  }, [rules])

  function commit(next: EditableRule[]): void {
    setDraft(next)
    const id = ruleSetId ?? onEnsureRuleSetId()
    onSave(
      id,
      next.map((r) => ({ tier: r.tier, label: r.label }))
    )
  }

  return (
    <div className="w-full max-w-md p-4 overflow-y-auto">
      <div className="text-xs font-bold uppercase tracking-wide mb-2.5" style={{ color: 'var(--color-text-faint)' }}>
        Tutor rules
      </div>

      <div
        className="flex items-center gap-2 px-2.5 py-2 mb-2.5 text-xs rounded"
        style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-faint)' }}
      >
        <MessageCircleOff size={14} />
        The tutor only acts when the student asks it to — reactive-only is fixed for every
        course and isn&apos;t something you configure here.
      </div>

      <div
        className="flex items-center gap-2.5 px-2.5 py-2 mb-3 text-xs rounded"
        style={{
          border: '2px solid var(--color-error, #e4572e)',
          color: 'var(--color-text)'
        }}
      >
        <ShieldAlert size={14} />
        <span className="flex-1">
          <strong>Built-in guardrail:</strong> can never write directly to this lesson&apos;s graded file(s).
        </span>
        <span className="text-[10.5px]" style={{ color: 'var(--color-text-faint)' }}>
          Not editable
        </span>
      </div>

      {draft.length === 0 && (
        <div className="text-sm py-2" style={{ color: 'var(--color-text-faint)' }}>
          No additional rules yet — the built-in guardrail above still applies.
        </div>
      )}
      {draft.map((rule, i) => (
        <RuleRow
          key={rule.id}
          rule={rule}
          onChange={(updated) => {
            const next = draft.slice()
            next[i] = updated
            commit(next)
          }}
          onRemove={() => commit(draft.filter((_, idx) => idx !== i))}
        />
      ))}

      <button
        type="button"
        onClick={() =>
          commit([...draft, { id: crypto.randomUUID(), tier: 'recommended', label: '' }])
        }
        className="mt-2.5 inline-flex items-center gap-1.5 text-xs rounded px-3 py-1.5"
        style={{ border: '1px dashed var(--color-text-faint)', color: 'var(--color-text-faint)' }}
      >
        <Plus size={12} /> Add rule
      </button>
    </div>
  )
}

import * as React from 'react'
import { Pencil, Plus, X } from 'lucide-react'
import type { Edge, GraphNode, PipelineData, RuleTier } from '@shared/pipeline-types'
import {
  describeRule,
  NEW_RULE,
  removeRule,
  ruleProblem,
  ruleTargets,
  saveRule,
  settingsFromDraft,
  settingsOf,
  type RuleSettings
} from '@shared/pipeline-rules'
import { errorReason } from '@renderer/lib/error-reason'
import { Button } from '../ui/Button'
import { Hint } from '../ui/Hint'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { FieldRow } from './FieldRow'

const CHECKS: Array<{ value: RuleSettings['check']; label: string }> = [
  { value: 'passes', label: 'The step finishes without failing' },
  { value: 'grade', label: 'The work gets a good enough grade' },
  { value: 'person', label: 'A person accepts the result' }
]

const TIERS: Array<{ value: RuleTier; label: string }> = [
  { value: 'locked', label: 'Locked: no way around it' },
  { value: 'overridable', label: 'Overridable: I can let it pass' },
  { value: 'recommended', label: 'Recommended: only warns' }
]

/** The grades an agent gives. There is no plus or minus. */
const GRADES = ['A', 'B', 'C', 'D']

interface RulesFieldProps {
  node: GraphNode
  nodes: GraphNode[]
  edges: Edge[]
  onChange: (edit: (pipeline: PipelineData) => PipelineData) => void
}

/** A step's rules: what is checked when it ends, and what happens if the check fails. */
export function RulesField({ node, nodes, edges, onChange }: RulesFieldProps): React.JSX.Element {
  // 'new', or the id of the rule being changed.
  const [editing, setEditing] = React.useState<string | null>(null)
  const edited = node.rules.find((r) => r.id === editing)

  return (
    <section aria-label="Rules">
      <div className="mb-1 flex items-center gap-1">
        <h3 className="text-xs font-medium text-text-muted">Rules</h3>
        <Hint label="rules">A rule is checked every time this step ends. You choose what happens if the check fails.</Hint>
      </div>
      <ul className="flex flex-col">
        {node.rules.map((rule) => {
          const text = describeRule(rule, nodes, edges)
          return (
            <li key={rule.id} className="flex items-start gap-1 border-b border-border py-1.5 text-sm">
              <span className="min-w-0 flex-1">
                {rule.text != null && <span className="block [overflow-wrap:anywhere]">{rule.text}</span>}
                <span className={rule.text != null ? 'block text-xs text-text-muted' : 'block'}>{text}</span>
              </span>
              {settingsOf(rule, edges) != null && (
                <button
                  type="button"
                  aria-label={`Change rule: ${text}`}
                  onClick={() => setEditing(rule.id)}
                  className="rounded-md p-1 text-text-muted hover:text-text"
                >
                  <Pencil size={14} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                aria-label={`Remove rule: ${text}`}
                onClick={() => {
                  if (editing === rule.id) setEditing(null)
                  onChange((p) => removeRule(p, node.id, rule.id))
                }}
                className="rounded-md p-1 text-text-muted hover:text-text"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      {editing == null ? (
        <Button variant="ghost" size="sm" className="-ml-3" leftIcon={<Plus size={13} />} onClick={() => setEditing('new')}>
          Add rule
        </Button>
      ) : (
        <RuleForm
          key={editing}
          node={node}
          nodes={nodes}
          edges={edges}
          initial={(edited != null ? settingsOf(edited, edges) : null) ?? NEW_RULE}
          onSave={(settings) => {
            // Checked here first, so that a rule that can't work is explained and not saved.
            saveRule({ steps: [], nodes, edges }, node.id, settings, edited?.id)
            onChange((p) => saveRule(p, node.id, settings, edited?.id))
            setEditing(null)
          }}
          onCancel={() => setEditing(null)}
        />
      )}
    </section>
  )
}

function RuleForm({
  node,
  nodes,
  edges,
  initial,
  onSave,
  onCancel
}: {
  node: GraphNode
  nodes: GraphNode[]
  edges: Edge[]
  initial: RuleSettings
  onSave: (settings: RuleSettings) => void
  onCancel: () => void
}): React.JSX.Element {
  const [settings, setSettings] = React.useState(initial)
  const [note, setNote] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const drafted = React.useRef(initial.text)
  const set = (change: Partial<RuleSettings>): void => {
    setError(null)
    setSettings((prev) => ({ ...prev, ...change }))
  }

  /** Sets the choices below from the sentence. The person can still change each one before saving. */
  async function draft(): Promise<void> {
    const text = settings.text.trim()
    if (text === '' || text === drafted.current) return
    drafted.current = text
    try {
      const found = await window.shopfloor.rules.draftFromText(node.id, text)
      setSettings((prev) => settingsFromDraft(found, prev))
      const isAboutACommand = found.check != null && found.check.condition.source !== 'grade'
      const runsCommands = ['run-tests', 'run-shell', 'custom'].includes(node.step.type)
      setNote(
        isAboutACommand && !runsCommands
          ? 'This step doesn’t run tests or checks itself. Put this rule on a Tests or Command step after it.'
          : null
      )
    } catch (err) {
      setError(errorReason(err, 'Could not read the rule. Set it below.'))
    }
  }

  const targets = ruleTargets(nodes, edges, node.id, settings.otherwise).map((n) => ({
    value: n.id,
    label: n.id === node.id ? `${n.name} (this step)` : n.name
  }))

  return (
    <form
      aria-label="Rule"
      className="mt-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        const problem = ruleProblem(settings)
        if (problem != null) {
          setError(problem)
          return
        }
        try {
          onSave(settings)
        } catch (err) {
          setError(errorReason(err, 'This rule can’t be saved.'))
        }
      }}
    >
      <FieldRow label="In your words">
        <Input
          autoFocus
          value={settings.text}
          placeholder="Security must be graded A or better"
          onChange={(e) => set({ text: e.target.value })}
          onBlur={() => void draft()}
        />
      </FieldRow>
      <FieldRow label="What is checked" group>
        <Select
          ariaLabel="What is checked"
          value={settings.check}
          options={CHECKS}
          onValueChange={(check) => set({ check: check as RuleSettings['check'] })}
        />
        {note != null && <p className="mt-1 text-xs text-warning">{note}</p>}
      </FieldRow>
      {settings.check === 'grade' && (
        <div className="grid grid-cols-2 gap-3">
          <FieldRow label="Graded on">
            <Input value={settings.dimension} onChange={(e) => set({ dimension: e.target.value })} />
          </FieldRow>
          <FieldRow label="At least" group>
            <Select
              ariaLabel="At least"
              value={settings.threshold}
              options={[...new Set([...GRADES, settings.threshold])].map((g) => ({ value: g, label: g }))}
              onValueChange={(threshold) => set({ threshold })}
            />
          </FieldRow>
        </div>
      )}
      {settings.check !== 'person' && (
        <>
          <FieldRow label="If not" group>
            <Select
              ariaLabel="If not"
              value={settings.otherwise}
              options={[
                { value: 'stop', label: 'Stop the run' },
                { value: 'go-back', label: 'Go back and try again' },
                { value: 'go-to', label: 'Go to another step' }
              ]}
              onValueChange={(otherwise) => set({ otherwise: otherwise as RuleSettings['otherwise'], targetNodeId: '' })}
            />
          </FieldRow>
          {settings.otherwise !== 'stop' && targets.length === 0 && (
            <p className="mb-4 text-xs text-text-muted">There is no such step yet. Add one first.</p>
          )}
          {settings.otherwise !== 'stop' && targets.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <FieldRow label="Step" group>
                <Select
                  ariaLabel="Step"
                  placeholder="Choose a step"
                  value={settings.targetNodeId}
                  options={targets}
                  onValueChange={(targetNodeId) => set({ targetNodeId })}
                />
              </FieldRow>
              {settings.otherwise === 'go-back' && (
                <FieldRow label="Times at most">
                  <Input
                    type="number"
                    min={1}
                    value={Number.isNaN(settings.times) ? '' : settings.times}
                    onChange={(e) => set({ times: e.target.valueAsNumber })}
                  />
                </FieldRow>
              )}
            </div>
          )}
          {settings.otherwise !== 'go-back' && (
            <FieldRow
              label="How strict"
              group
              hint="Locked can never be bypassed. Overridable stops until you let it pass. Recommended only warns."
            >
              <Select
                ariaLabel="How strict"
                value={settings.tier}
                options={TIERS}
                onValueChange={(tier) => set({ tier: tier as RuleTier })}
              />
            </FieldRow>
          )}
        </>
      )}
      {error != null && <p role="alert" className="mb-2 text-xs text-error">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm">Save rule</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

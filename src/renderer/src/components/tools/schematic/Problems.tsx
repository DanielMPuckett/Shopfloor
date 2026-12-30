import * as React from 'react'
import { Button } from '@components/ui/Button'
import { Hint } from '@components/ui/Hint'
import { Select } from '@components/ui/Select'
import { StateLabel } from '@components/ui/StateLabel'
import type { Problem } from '@shared/circuit/check'
import type { CircuitDesign, SheetUse } from '@shared/circuit/design'
import { CHECK_RULES, RULE_IDS, type CheckRule } from '@shared/circuit/rules'
import { STATE_OF } from './SheetCanvas'

export interface ProblemsProps {
  design: CircuitDesign
  uses: readonly SheetUse[]
  problems: readonly Problem[]
  problem?: Problem
  onProblem: (problem: Problem) => void
  onChange: (design: CircuitDesign) => void
}

/** More than this can't be read anyway, and the first ones come back once those are solved. */
const MOST = 200

/** Everything that the wiring check found, sheet by sheet. */
export function Problems({ design, uses, problems, problem, onProblem, onChange }: ProblemsProps): React.JSX.Element {
  const off = RULE_IDS.filter((rule) => design.check?.[rule] === 'off')
  const current = React.useRef<HTMLLIElement>(null)
  React.useEffect(() => {
    // Tests have no layout to scroll in
    current.current?.scrollIntoView?.({ block: 'nearest' })
  }, [problem])

  function setRule(rule: CheckRule, value: 'error' | 'warning' | 'off' | null): void {
    const { [rule]: _old, ...others } = design.check ?? {}
    const check = { ...others, ...(value != null && value !== CHECK_RULES[rule].severity ? { [rule]: value } : {}) }
    const { check: _before, ...rest } = design
    onChange(Object.keys(check).length > 0 ? { ...rest, check } : rest)
  }

  const shown = problems.slice(0, MOST)
  const bySheet = uses.map((use) => ({ use, found: shown.filter((p) => p.path === use.path) })).filter(({ found }) => found.length > 0)
  return (
    <div className="flex flex-col gap-4 p-4">
      <h2 className="flex items-center gap-1 text-lg font-semibold">
        Wiring check
        <Hint label="the wiring check">It goes on while you draw. It finds mistakes in the drawing, but it can’t tell whether the circuit does what you want.</Hint>
      </h2>
      {bySheet.map(({ use, found }) => (
        <section key={use.path} aria-label={`Problems on ${use.names.join(' / ') || design.sheets[use.sheet].name}`}>
          {uses.length > 1 && <h3 className="mb-1 text-xs text-text-muted">{use.names.join(' / ') || design.sheets[use.sheet].name}</h3>}
          <ul className="divide-y divide-border border-y border-border">
            {found.map((p, i) => (
              <li key={i} ref={p === problem ? current : undefined} className="py-2">
                <button type="button" aria-current={p === problem ? 'true' : undefined} className="block w-full rounded-md text-left text-sm -outline-offset-2 hover:bg-accent-subtle" onClick={() => onProblem(p)}>
                  <StateLabel state={STATE_OF[p.severity]}>{CHECK_RULES[p.rule].name}</StateLabel>
                  <span className={p === problem ? 'block' : 'line-clamp-2'}>{p.text}</span>
                </button>
                {p === problem && (
                  <Select
                    className="mt-2"
                    label="In this schematic it counts as"
                    value={p.severity}
                    options={[{ value: 'error', label: 'An error' }, { value: 'warning', label: 'A warning' }, { value: 'off', label: 'Nothing' }]}
                    onValueChange={(value) => setRule(p.rule, value as 'error' | 'warning' | 'off')}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {problems.length > MOST && <p className="text-sm">And {problems.length - MOST} more</p>}
      {off.length > 0 && (
        <section aria-label="Turned off">
          <h3 className="mb-1 text-xs text-text-muted">Turned off in this schematic</h3>
          <ul className="divide-y divide-border border-y border-border">
            {off.map((rule) => (
              <li key={rule} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                {CHECK_RULES[rule].name}
                <Button size="sm" variant="ghost" aria-label={`Turn on ${CHECK_RULES[rule].name}`} onClick={() => setRule(rule, null)}>Turn on</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

import * as React from 'react'
import type { WaveStep } from '@shared/ipc-types'
import { StateLabel } from '@components/ui/StateLabel'
import { ItemChip } from '@components/items/ItemChip'
import { itemTypeInfo } from '@components/items/itemTypes'

const MAX_CHIPS = 12

/** How a finished step went: what its tool measured and what it returned. Nothing until it has finished. */
export function StepResult({ step }: { step: WaveStep }): React.JSX.Element | null {
  if (step.status !== 'complete' && step.status !== 'failed') return null
  const { result, items = [] } = step
  const state = step.status === 'failed' || result?.passed === false ? 'failed' : 'done'
  return (
    <section aria-label="Result" className="mx-4 mt-3 flex flex-col gap-2 border-b border-border pb-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <StateLabel state={state} className="font-semibold" />
        {result != null && <span>{result.summary}</span>}
      </div>
      {result != null && result.measures.length > 0 && (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
          {result.measures.map((m) => (
            <div key={m.name} className="flex gap-1.5">
              <dt className="text-text-muted">{m.name}</dt>
              <dd className={m.ok === false ? 'text-error' : undefined}>
                {m.value}
                {m.ok === false && <span className="sr-only">, not good enough</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-text-muted">{items.length > 0 ? 'Returned' : 'Returned nothing'}</span>
        {items.slice(0, MAX_CHIPS).map(({ type, name }, i) => (
          <ItemChip key={i} item={{ id: String(i), type, name: name === type ? itemTypeInfo(type).label : name }} className="h-6 px-1.5" />
        ))}
        {items.length > MAX_CHIPS && <span className="text-text-muted">and {items.length - MAX_CHIPS} more</span>}
      </div>
    </section>
  )
}

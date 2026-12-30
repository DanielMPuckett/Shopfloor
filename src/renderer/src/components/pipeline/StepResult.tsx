import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import type { AttachedItem, WaveStep } from '@shared/ipc-types'
import { StateLabel } from '@components/ui/StateLabel'
import { ItemChip } from '@components/items/ItemChip'
import { itemTypeInfo } from '@components/items/itemTypes'
import { opensItem } from '@components/tools/toolInfo'
import { toast } from '@components/ui/Toast'
import { errorReason } from '@renderer/lib/error-reason'
import { sendTo, WORK_BOARD } from '@renderer/lib/send-to'
import { BUILT_TOOLS, findToolAction, type BuiltTool } from '@shared/tools'

const MAX_CHIPS = 12

/** The tool that shows an item: the one that made it, or else another one that takes it. */
function toolFor({ type, from }: AttachedItem): BuiltTool | undefined {
  const fits = BUILT_TOOLS.filter((tool) => tool.id !== WORK_BOARD && opensItem(type, tool))
  return fits.find((tool) => tool.name === from.tool) ?? fits[0]
}

/** What a step returned is attached to the task of its run, and opens from there. */
function useAttached({ runId, stepName, status }: WaveStep, projectId: string, taskId: string): AttachedItem[] {
  const [items, setItems] = React.useState<AttachedItem[]>([])
  React.useEffect(() => {
    let isOld = false
    window.shopfloor.tasks.list(projectId).then(
      (tasks) => !isOld && setItems((tasks.find((t) => t.id === taskId)?.items ?? []).filter(({ from }) => from.runId === runId && from.step === stepName)),
      () => undefined
    )
    return () => {
      isOld = true
    }
  }, [projectId, taskId, runId, stepName, status])
  return items
}

/** How a finished step went: what its tool measured and what it returned. Nothing until it has finished. */
export function StepResult({ step, projectId, taskId }: { step: WaveStep; projectId: string; taskId: string }): React.JSX.Element | null {
  const navigate = useNavigate()
  const attached = useAttached(step, projectId, taskId)
  if (step.status !== 'complete' && step.status !== 'failed') return null
  const { result, items = [], toolUses = [] } = step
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
        {items.slice(0, MAX_CHIPS).map(({ type, name }, i) => {
          const kept = attached.find((a) => a.type === type && a.name === name)
          const tool = kept != null ? toolFor(kept) : undefined
          const open = kept != null && tool != null ? (): void => void sendTo(projectId, { type, name, taskId, itemId: kept.id }, tool).then(({ to, state: sent }) => navigate(to, { state: sent }), (err: unknown) => toast.error(`${name} could not be opened`, { description: errorReason(err, 'Please try again.') })) : undefined
          return <ItemChip key={i} item={{ id: String(i), type, name: name === type ? itemTypeInfo(type).label : name }} onOpen={open} className="h-6 px-1.5" />
        })}
        {items.length > MAX_CHIPS && <span className="text-text-muted">and {items.length - MAX_CHIPS} more</span>}
      </div>
      {toolUses.length > 0 && (
        <ul aria-label="Tools the agent used" className="flex flex-col gap-1 text-xs">
          {toolUses.map((use, i) => (
            <li key={i}>
              <details>
                <summary className="cursor-pointer">
                  <span className="text-text-muted">Used </span>
                  {findToolAction(`${use.tool}/${use.action}`)?.action.name ?? `${use.tool} ${use.action}`}:{' '}
                  <span className={use.result?.passed === true ? undefined : 'text-error'}>{use.result?.summary ?? use.problem}</span>
                </summary>
                <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-bg p-2 font-mono">{use.input}</pre>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

import * as React from 'react'
import { ArrowDown, Plus, X } from 'lucide-react'
import type { Edge, GraphNode } from '@shared/pipeline-types'
import { itemTypeInfo } from '@components/items/itemTypes'
import { GraphCanvas } from '@components/pipeline/graph/GraphCanvas'
import { ResultBar } from '@components/tools/ResultBar'
import { ToolFrame } from '@components/tools/ToolFrame'
import { ToolPicker } from '@components/tools/ToolPicker'
import { joinPorts, toolNode, type ToolInfo } from '@components/tools/toolInfo'
import { Button } from '@components/ui/Button'
import { TOOLS } from './data'

export interface PipelineState {
  nodes: GraphNode[]
  edges: Edge[]
}

function join(source: GraphNode, target: GraphNode): Edge[] {
  const ports = joinPorts(source, target)
  if (ports == null) return []
  return [{ id: `${source.id}-${target.id}`, sourceNodeId: source.id, sourcePortId: ports.from.id, targetNodeId: target.id, targetPortId: ports.to.id }]
}

function pipelineOf(ids: string[]): PipelineState {
  const nodes = ids.flatMap((id) => TOOLS.filter((t) => t.id === id).map((t) => toolNode(t, id)))
  return { nodes, edges: nodes.slice(1).flatMap((node, i) => join(nodes[i], node)) }
}

export const START_PIPELINE = pipelineOf(['packets', 'schematic', 'circuit-simulator'])

let nextNode = 0

export interface ToolPipelineProps {
  value: PipelineState
  onChange: (next: PipelineState) => void
}

/** Builds a pipeline from tools, on the app's real pipeline canvas. */
export function ToolPipeline({ value, onChange }: ToolPipelineProps): React.JSX.Element {
  const { nodes, edges } = value
  /** The step the new tool goes after, or null while the picker is closed. */
  const [after, setAfter] = React.useState<string | 'start' | null>(null)
  const addRef = React.useRef<HTMLButtonElement>(null)
  const nameOf = (id: string): string => nodes.find((n) => n.id === id)?.name ?? ''
  const toolOf = (node: GraphNode): ToolInfo | undefined => TOOLS.find((t) => node.step.type === 'custom' && t.command === node.step.exec)
  const afterNode = nodes.find((n) => n.id === after)
  const loose = nodes.length > 1 ? nodes.filter((n) => !edges.some((e) => e.sourceNodeId === n.id || e.targetNodeId === n.id)) : []

  function add(tool: ToolInfo): void {
    // Steps are told apart by name, so each one gets its own
    let name = tool.name
    for (let n = 2; nodes.some((node) => node.name === name); n += 1) name = `${tool.name} ${n}`
    const node = toolNode(tool, `${tool.id}-${(nextNode += 1)}`, name)
    const source = nodes.find((n) => n.id === after)
    if (source == null) {
      onChange({ nodes: [...nodes, node], edges })
      return
    }
    // The steps that came next now follow the new one
    const moved = edges.filter((e) => e.sourceNodeId === source.id)
    const kept = edges.filter((e) => e.sourceNodeId !== source.id)
    const onward = moved.flatMap((e) => nodes.filter((n) => n.id === e.targetNodeId).flatMap((target) => join(node, target)))
    const at = nodes.indexOf(source) + 1
    onChange({ nodes: [...nodes.slice(0, at), node, ...nodes.slice(at)], edges: [...kept, ...join(source, node), ...onward] })
  }

  function remove(node: GraphNode): void {
    const before = edges.filter((e) => e.targetNodeId === node.id && e.sourceNodeId !== node.id).flatMap((e) => nodes.filter((n) => n.id === e.sourceNodeId))
    const next = edges.filter((e) => e.sourceNodeId === node.id && e.targetNodeId !== node.id).flatMap((e) => nodes.filter((n) => n.id === e.targetNodeId))
    const rest = edges.filter((e) => e.sourceNodeId !== node.id && e.targetNodeId !== node.id)
    const healed = before.flatMap((b) => next.flatMap((n) => (rest.some((e) => e.sourceNodeId === b.id && e.targetNodeId === n.id) ? [] : join(b, n))))
    onChange({ nodes: nodes.filter((n) => n !== node), edges: [...rest, ...healed] })
    addRef.current?.focus()
  }

  return (
    <ToolFrame
      name="Pipeline"
      canvas
      actions={<Button ref={addRef} size="sm" leftIcon={<Plus size={14} />} onClick={() => setAfter(nodes[nodes.length - 1]?.id ?? 'start')}>Add tool</Button>}
      result={
        nodes.length === 0 ? undefined : loose.length > 0 ? (
          <ResultBar state="needs-you" reason={`${loose[0].name} is not joined to another step.`} />
        ) : (
          <ResultBar state="waiting" reason={`Not started. ${nodes.length} ${nodes.length === 1 ? 'step' : 'steps, all joined'}.`} />
        )
      }
      sideLabel="Steps"
      side={
        <ol>
          {nodes.map((node) => {
            const incoming = edges.filter((e) => e.targetNodeId === node.id)
            return (
              <li key={node.id} className="border-b border-border py-2.5 pl-4 pr-2">
                {incoming.map((e) => {
                  const type = node.inputPorts.find((p) => p.id === e.targetPortId)?.type ?? 'any'
                  return (
                    <span key={e.id} className="mb-1 flex items-center gap-1.5 text-xs text-text-muted">
                      <ArrowDown size={12} aria-hidden="true" /> {itemTypeInfo(type).label} from {nameOf(e.sourceNodeId)}
                    </span>
                  )
                })}
                <span className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold">{node.name}</span>
                  <span className="flex shrink-0">
                    <button type="button" aria-label={`Add a tool after ${node.name}`} title="Add a tool after this" onClick={() => setAfter(node.id)} className="grid size-7 place-items-center rounded-md text-text-muted hover:bg-accent-subtle hover:text-text">
                      <Plus size={15} aria-hidden="true" />
                    </button>
                    <button type="button" aria-label={`Remove ${node.name}`} title="Remove" onClick={() => remove(node)} className="grid size-7 place-items-center rounded-md text-text-muted hover:bg-accent-subtle hover:text-text">
                      <X size={15} aria-hidden="true" />
                    </button>
                  </span>
                </span>
              </li>
            )
          })}
        </ol>
      }
    >
      <GraphCanvas nodes={nodes} edges={edges} onChangeGraph={(n, e) => onChange({ nodes: n, edges: e })} />
      <ToolPicker
        open={after != null}
        onOpenChange={(open) => !open && setAfter(null)}
        title={afterNode != null ? `Add a tool after ${afterNode.name}` : 'Add a tool'}
        tools={TOOLS}
        suggestedIds={afterNode != null ? toolOf(afterNode)?.worksWith : undefined}
        onPick={add}
      />
    </ToolFrame>
  )
}

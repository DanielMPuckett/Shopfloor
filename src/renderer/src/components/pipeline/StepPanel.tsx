import { NativeSelect } from '@components/ui/NativeSelect'
import * as React from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import type { WaveStep } from '@shared/ipc-types'
import type { Edge, GraphNode, McpServerDefinition, PipelineData, PipelineStep, Port } from '@shared/pipeline-types'
import { arePortTypesCompatible } from '@shared/pipeline-graph'
import { ITEM_TYPES, itemTypeInfo } from '@components/items/itemTypes'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { RulesField } from './RulesField'
import { StepFields } from './StepFields'
import { StepOutput } from './StepOutput'
import { StepResult } from './StepResult'
import { stepKind } from './stepKinds'

type Side = 'in' | 'out'

/** Ports of one side, with the name and quantity of what they carry. */
function PortList({
  side,
  node,
  nodes,
  edges,
  onChange
}: {
  side: Side
  node: GraphNode
  nodes: GraphNode[]
  edges: Edge[]
  onChange: (ports: Port[]) => void
}): React.JSX.Element {
  const ports = side === 'in' ? node.inputPorts : node.outputPorts
  const [refusal, setRefusal] = React.useState<string | null>(null)
  const edgesOf = (portId: string): Edge[] =>
    edges.filter((e) =>
      side === 'in'
        ? e.targetNodeId === node.id && e.targetPortId === portId
        : e.sourceNodeId === node.id && e.sourcePortId === portId
    )

  function setType(port: Port, type: string): void {
    // Changing it anyway would break a connection, and the file couldn't be saved.
    for (const edge of edgesOf(port.id)) {
      const other = nodes.find((n) => n.id === (side === 'in' ? edge.sourceNodeId : edge.targetNodeId))
      const otherPort =
        side === 'in'
          ? other?.outputPorts.find((p) => p.id === edge.sourcePortId)
          : other?.inputPorts.find((p) => p.id === edge.targetPortId)
      if (other != null && otherPort != null && !arePortTypesCompatible(type, otherPort.type)) {
        setRefusal(`${other.name} ${side === 'in' ? 'produces' : 'accepts'} ${otherPort.type}. Remove that connection first.`)
        return
      }
    }
    setRefusal(null)
    onChange(ports.map((p) => (p.id === port.id ? { ...p, type, allowsMixedTypes: type === 'any' } : p)))
  }

  function add(): void {
    const base = side === 'in' ? 'in' : 'out'
    let id = `${base}-${ports.length + 1}`
    for (let i = ports.length + 2; ports.some((p) => p.id === id); i++) id = `${base}-${i}`
    onChange([
      ...ports,
      { id, type: 'text', minItems: side === 'in' ? 1 : 0, maxItems: null, allowsMixedTypes: false }
    ])
  }

  const title = side === 'in' ? 'Accepts' : 'Produces'
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-xs font-medium text-text-muted">{title}</h3>
      {ports.map((port) => (
        <div key={port.id} className="mb-1.5 flex items-center gap-1.5">
          <PortType side={side} port={port} onCommit={(type) => setType(port, type)} />
          <NativeSelect
            aria-label={`How many ${itemTypeInfo(port.type).label}`}
            value={port.maxItems === 1 ? 'one' : 'many'}
            onChange={(e) =>
              onChange(ports.map((p) => (p.id === port.id ? { ...p, maxItems: e.target.value === 'one' ? 1 : null } : p)))
            }
          >
            <option value="one">one</option>
            <option value="many">many</option>
          </NativeSelect>
          <button
            type="button"
            aria-label={`Remove ${itemTypeInfo(port.type).label}`}
            disabled={edgesOf(port.id).length > 0}
            title={edgesOf(port.id).length > 0 ? 'Remove its connections first' : undefined}
            onClick={() => onChange(ports.filter((p) => p.id !== port.id))}
            className="rounded-md p-1 text-text-muted hover:text-text disabled:opacity-40"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ))}
      {refusal != null && <p role="alert" className="mb-1.5 text-xs text-error">{refusal}</p>}
      <Button variant="ghost" size="sm" className="-ml-3" leftIcon={<Plus size={13} />} onClick={add}>
        {side === 'in' ? 'Add input' : 'Add output'}
      </Button>
    </section>
  )
}

/** Free text, because people name their own item types. Saved on leaving the field, not at every letter. */
function PortType({ side, port, onCommit }: { side: Side; port: Port; onCommit: (type: string) => void }): React.JSX.Element {
  const [text, setText] = React.useState(port.type)
  React.useEffect(() => setText(port.type), [port.type])
  function commit(): void {
    const type = text.trim()
    if (type !== '' && type !== port.type) onCommit(type)
    // Shows the type it really has. A change that was accepted arrives as a new `port.type`.
    setText(port.type)
  }
  return (
    <input
      aria-label={side === 'in' ? 'Accepted type' : 'Produced type'}
      list="pipeline-item-types"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit() }}
      className="h-8 min-w-0 flex-1 rounded-md border border-border bg-bg-raised px-2 text-sm"
    />
  )
}

export interface StepPanelProps {
  projectPath: string
  node: GraphNode
  nodes: GraphNode[]
  edges: Edge[]
  problems: string[]
  pipelineNames: string[]
  mcpServers?: Record<string, McpServerDefinition>
  /** The step's last try in the run that is shown. */
  lastTry?: WaveStep
  projectId: string
  /** The task of that run. */
  taskId?: string
  onChangeStep: (step: PipelineStep) => void
  onChangeNode: (node: GraphNode) => void
  /** Rules can change connections too, so they change the whole pipeline. */
  onChangePipeline: (edit: (pipeline: PipelineData) => PipelineData) => void
  onRemove: () => void
  onClose: () => void
}

/** The selected step's settings, below the flowchart. */
export function StepPanel({
  projectPath,
  node,
  nodes,
  edges,
  problems,
  pipelineNames,
  mcpServers,
  lastTry,
  projectId,
  taskId,
  onChangeStep,
  onChangeNode,
  onChangePipeline,
  onRemove,
  onClose
}: StepPanelProps): React.JSX.Element {
  const { label } = stepKind(node.step)
  return (
    <section aria-label={`${node.name} settings`} className="flex h-full flex-col">
      <header className="flex items-center gap-3 px-4 pt-3">
        <h2 className="text-sm font-semibold">{node.name || 'Unnamed step'}</h2>
        <span className="text-xs text-text-muted">{label}</span>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" leftIcon={<Trash2 size={14} />} onClick={onRemove}>Remove step</Button>
        <Button variant="ghost" size="sm" aria-label="Close settings" onClick={onClose}><X size={16} /></Button>
      </header>
      {lastTry != null && taskId != null && <StepResult step={lastTry} projectId={projectId} taskId={taskId} />}
      {lastTry != null && <StepOutput step={lastTry} projectPath={projectPath} />}
      <div className="relative grid min-h-0 flex-1 grid-cols-1 gap-8 overflow-y-auto px-4 pb-4 pt-3 min-[900px]:grid-cols-[minmax(260px,5fr)_minmax(210px,3fr)_minmax(280px,4fr)]">
        <div>
          <div className="mb-4">
            <Input
              label="Name"
              value={node.step.name}
              onChange={(e) => onChangeNode({ ...node, name: e.target.value, step: { ...node.step, name: e.target.value } })}
            />
          </div>
          <StepFields
            projectPath={projectPath}
            step={node.step}
            pipelineNames={pipelineNames}
            mcpServers={mcpServers}
            onChange={onChangeStep}
          />
        </div>
        <div className="flex flex-col gap-4">
          <PortList
            side="in"
            node={node}
            nodes={nodes}
            edges={edges}
            onChange={(inputPorts) => onChangeNode({ ...node, inputPorts })}
          />
          <PortList
            side="out"
            node={node}
            nodes={nodes}
            edges={edges}
            onChange={(outputPorts) => onChangeNode({ ...node, outputPorts })}
          />
          {problems.map((p) => <p key={p} className="text-xs text-warning">{p}</p>)}
        </div>
        <RulesField node={node} nodes={nodes} edges={edges} onChange={onChangePipeline} />
      </div>
      <datalist id="pipeline-item-types">
        <option value="any" />
        {Object.keys(ITEM_TYPES).map((type) => <option key={type} value={type} />)}
      </datalist>
    </section>
  )
}

import * as React from 'react'
import { ChevronLeft, type LucideIcon } from 'lucide-react'
import type { GraphNode, PipelineStep } from '@shared/pipeline-types'
import { arePortTypesCompatible, asksAgentFor, newStepPorts, type StepPlacement } from '@shared/pipeline-graph'
import {
  BUILT_TOOLS, findTool, joinPorts, toolCall, toolCallProblems, toolCommand,
  type BuiltTool, type ToolAction, type ToolOptions
} from '@shared/tools'
import { itemTypeInfo } from '../items/itemTypes'
import { ToolList } from '../tools/ToolPicker'
import { Button } from '../ui/Button'
import { Dialog, DialogContent } from '../ui/Dialog'
import { Input } from '../ui/Input'
import { NativeSelect } from '../ui/NativeSelect'
import { STEP_KINDS, TOOL_KIND } from './stepKinds'
import { ToolOptionFields } from './ToolOptionFields'

interface StepTypePickerProps {
  open: boolean
  /** The step the new one goes next to. Left out for the first step. */
  anchor?: GraphNode
  onClose: () => void
  onSelect: (step: PipelineStep, placement?: StepPlacement) => void
}

type Stage = { at: 'kinds' } | { at: 'tools' } | { at: 'actions'; tool: BuiltTool } | { at: 'set-up'; tool: BuiltTool; action: ToolAction }

export function StepTypePicker({ open, anchor, onClose, onSelect }: StepTypePickerProps): React.JSX.Element {
  const [query, setQuery] = React.useState('')
  const [where, setWhere] = React.useState<StepPlacement['where']>('after')
  const [stage, setStage] = React.useState<Stage>({ at: 'kinds' })

  React.useEffect(() => {
    if (!open) return
    setQuery('')
    setWhere('after')
    setStage({ at: 'kinds' })
  }, [open])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (text: string): boolean => words.every((word) => text.toLowerCase().includes(word))
  const kinds = STEP_KINDS.filter((k) => matches(`${k.label} ${k.description}`))
  const showsTools = matches(`${TOOL_KIND.label} ${TOOL_KIND.description}`)
  // Someone who knows what they need shouldn't have to find the tool first
  const actions =
    words.length === 0
      ? []
      : BUILT_TOOLS.flatMap((tool) => tool.actions.filter((a) => matches(`${tool.name} ${a.name} ${a.summary}`)).map((action) => ({ tool, action })))

  const select = (step: PipelineStep, join?: StepPlacement['join']): void => {
    onSelect(step, anchor != null ? { where, nodeId: anchor.id, ...(where === 'after' && join != null ? { join } : {}) } : undefined)
    onClose()
  }
  const pickTool = (id: string): void => {
    const tool = findTool(id)
    if (tool == null) return
    setStage(tool.actions.length === 1 ? { at: 'set-up', tool, action: tool.actions[0] } : { at: 'actions', tool })
  }

  const title = stage.at === 'kinds' ? 'Add step' : stage.at === 'tools' ? 'Choose a tool' : stage.at === 'actions' ? stage.tool.name : stage.action.name
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent size="sm" title={title}>
        <div className="flex flex-col gap-3">
          {stage.at !== 'kinds' && (
            <Button
              variant="ghost"
              size="sm"
              className="-ml-3 self-start"
              leftIcon={<ChevronLeft size={14} />}
              onClick={() =>
                setStage(stage.at === 'tools' ? { at: 'kinds' } : stage.at === 'set-up' && stage.tool.actions.length > 1 ? { at: 'actions', tool: stage.tool } : { at: 'tools' })
              }
            >
              Back
            </Button>
          )}
          {anchor != null && (stage.at === 'kinds' || stage.at === 'set-up') && (
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="sr-only">Where to add it</legend>
              {(['after', 'beside'] as const).map((option) => (
                <label key={option} className="flex items-center gap-2">
                  <input type="radio" name="placement" checked={where === option} onChange={() => setWhere(option)} />
                  {option === 'after' ? `After “${anchor.name}”` : `At the same time as “${anchor.name}”`}
                </label>
              ))}
            </fieldset>
          )}
          {stage.at === 'kinds' && (
            <>
              <Input
                autoFocus
                type="search"
                value={query}
                aria-label="Search kinds of step"
                placeholder="Search steps and tools"
                onChange={(e) => setQuery(e.target.value)}
                onClear={() => setQuery('')}
              />
              <ul className="flex flex-col">
                {showsTools && <Choice {...TOOL_KIND} onPick={() => setStage({ at: 'tools' })} />}
                {actions.map(({ tool, action }) => (
                  <Choice
                    key={`${tool.id}/${action.id}`}
                    icon={TOOL_KIND.icon}
                    label={action.name}
                    description={tool.name}
                    onPick={() => setStage({ at: 'set-up', tool, action })}
                  />
                ))}
                {kinds.map((kind) => <Choice key={kind.type} {...kind} onPick={() => select(kind.initial)} />)}
              </ul>
              {kinds.length === 0 && actions.length === 0 && !showsTools && <p className="text-sm text-text-muted">No step or tool matches.</p>}
            </>
          )}
          {stage.at === 'tools' && (
            <ToolList
              tools={BUILT_TOOLS}
              suggestedIds={anchor != null ? findTool(toolCall(anchor.step)?.tool ?? '')?.worksWith : undefined}
              onPick={(tool) => pickTool(tool.id)}
            />
          )}
          {stage.at === 'actions' && (
            <ul className="flex flex-col">
              {stage.tool.actions.map((action) => (
                <Choice
                  key={action.id}
                  icon={TOOL_KIND.icon}
                  label={action.name}
                  description={action.summary}
                  onPick={() => setStage({ at: 'set-up', tool: stage.tool, action })}
                />
              ))}
            </ul>
          )}
          {stage.at === 'set-up' && (
            <ToolSetUp
              key={`${stage.tool.id}/${stage.action.id}`}
              tool={stage.tool}
              action={stage.action}
              before={where === 'after' ? anchor : undefined}
              onAdd={select}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Choice({ icon: Icon, label, description, onPick }: { icon: LucideIcon; label: string; description: string; onPick: () => void }): React.JSX.Element {
  return (
    <li>
      <button type="button" className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-accent-subtle" onClick={onPick}>
        <Icon size={18} className="shrink-0 text-text-muted" aria-hidden="true" />
        <span>
          <span className="block text-sm font-medium">{label}</span>
          <span className="block text-xs text-text-muted">{description}</span>
        </span>
      </button>
    </li>
  )
}

/** The last look at a tool's step before it is added: its settings, and what it gets from the step before. */
function ToolSetUp({
  tool,
  action,
  before,
  onAdd
}: {
  tool: BuiltTool
  action: ToolAction
  before?: GraphNode
  onAdd: (step: PipelineStep, join?: StepPlacement['join']) => void
}): React.JSX.Element {
  const [options, setOptions] = React.useState<ToolOptions>({})
  const [picked, setPicked] = React.useState<string | null>(null)
  const step: PipelineStep = { type: 'custom', name: tool.name, exec: toolCommand(tool.id, action.id, options) }
  const { inputPorts } = newStepPorts(step)

  const ways = (before?.outputPorts ?? []).flatMap((from) =>
    inputPorts.filter((to) => arePortTypesCompatible(from.type, to.type)).map((to) => ({ key: `${from.id} ${to.id}`, from, to }))
  )
  const best = before != null ? joinPorts(before, { inputPorts }) : null
  const suggested = best != null ? `${best.from.id} ${best.to.id}` : undefined
  const way = ways.find((w) => w.key === (picked ?? suggested))
  const missing = toolCallProblems({ tool: tool.id, action: action.id, options })

  return (
    <div>
      <p className="mb-4 text-sm text-text-muted">{action.summary}</p>
      <ToolOptionFields options={action.options} values={options} onChange={setOptions} />
      {before != null && ways.length > 0 && (
        <label className="mb-4 block">
          <span className="mb-1 block text-xs font-medium text-text-muted">What it gets from “{before.name}”</span>
          <NativeSelect value={way?.key} onChange={(e) => setPicked(e.target.value)}>
            {ways.map(({ key, from, to }) => (
              <option key={key} value={key}>
                {before != null && asksAgentFor(before.step, from, to)
                  ? `${itemTypeInfo(to.type).label}, which the agent is asked for`
                  : wayLabel(from.type, to.type)}
                {key === suggested && ways.length > 1 ? ' (suggested)' : ''}
              </option>
            ))}
          </NativeSelect>
        </label>
      )}
      {before != null && ways.length === 0 && (
        <p className="mb-4 text-sm text-text-muted">
          “{before.name}” makes nothing this tool can use, so they won’t be joined.
        </p>
      )}
      <Button
        size="sm"
        disabled={missing.length > 0}
        title={missing[0]}
        onClick={() => onAdd(step, way != null ? { from: way.from.id, to: way.to.id } : undefined)}
      >
        Add step
      </Button>
    </div>
  )
}

function wayLabel(from: string, to: string): string {
  if (from === 'any' && to === 'any') return 'Whatever it returns'
  const label = itemTypeInfo(from === 'any' ? to : from).label
  return from === 'any' ? `${label}, if it returns one` : label
}

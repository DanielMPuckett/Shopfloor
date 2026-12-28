import React, { useEffect, useState } from 'react'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Trash2, Plus, Bot, Terminal, TestTube, Hand, GitBranch, Wrench, AlertCircle } from 'lucide-react'
import { StepEditor } from './StepEditor'
import { StepTypePicker } from './StepTypePicker'
import { Dialog, DialogContent } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import type { PipelineStep, InvokeModelStep, RunShellStep, RunTestsStep, HumanGateStep, IfGradeBelowStep, CustomStep, McpServerDefinition } from '@shared/pipeline-types'

function stepIcon(type: string): React.ReactNode {
  const map: Record<string, React.ReactNode> = {
    'invoke-model': <Bot size={14} />,
    'run-shell': <Terminal size={14} />,
    'run-tests': <TestTube size={14} />,
    'human-gate': <Hand size={14} />,
    'if-grade-below': <GitBranch size={14} />,
    'custom': <Wrench size={14} />
  }
  return map[type] ?? <AlertCircle size={14} />
}

function stepSummary(step: PipelineStep): string {
  if (step.type === 'invoke-model') return (step as InvokeModelStep).model
  if (step.type === 'run-shell') {
    const cmd = (step as RunShellStep).command
    return cmd.slice(0, 40) || 'No command set'
  }
  if (step.type === 'run-tests') return (step as RunTestsStep).command ?? 'default test command'
  if (step.type === 'human-gate') return (step as HumanGateStep).prompt?.slice(0, 40) ?? 'Review required'
  if (step.type === 'if-grade-below') {
    const s = step as IfGradeBelowStep
    return `${s.dimension || '?'} < ${s.threshold}`
  }
  if (step.type === 'custom') return (step as CustomStep).exec || 'No executable set'
  return step.type
}

interface SortableStepTileProps {
  id: string
  step: PipelineStep
  isActive: boolean
  highlighted: boolean
  canReorder: boolean
  onSelect: () => void
  onDelete: () => void
}

function SortableStepTile({ id, step, isActive, highlighted, canReorder, onSelect, onDelete }: SortableStepTileProps): React.JSX.Element {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    boxShadow: highlighted ? '0 0 0 2px var(--color-accent)' : undefined
  }

  return (
    <div
      id={id}
      ref={setNodeRef}
      style={style}
      className={`group flex items-center gap-2 px-3 py-2.5 border rounded-[var(--radius-md)] cursor-pointer transition-colors ${
        isActive
          ? 'border-[var(--color-accent)] bg-[var(--color-accent-subtle)]'
          : 'border-[var(--color-border)] bg-[var(--color-bg)] hover:border-[var(--color-accent)]'
      }`}
      onClick={onSelect}
    >
      {canReorder && <button
        {...attributes}
        {...listeners}
        className="shrink-0 cursor-grab active:cursor-grabbing text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
        onClick={(e) => e.stopPropagation()}
        aria-label="Drag to reorder"
      >
        <GripVertical size={14} />
      </button>}
      <span className="text-[var(--color-accent)] shrink-0">{stepIcon(step.type)}</span>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-[var(--color-text)] truncate">{step.name || 'Unnamed'}</div>
        <div className="text-xs text-[var(--color-text-muted)] truncate">{stepSummary(step)}</div>
      </div>
      <Badge variant="outline" size="sm">{step.type}</Badge>
      <button
        className="shrink-0 opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[var(--color-error)]/10 hover:text-[var(--color-error)] text-[var(--color-text-muted)] transition-all"
        onClick={(e) => { e.stopPropagation(); onDelete() }}
        aria-label="Delete step"
      >
        <Trash2 size={13} />
      </button>
    </div>
  )
}

interface PipelineCanvasProps {
  pipelineName: string
  steps: PipelineStep[]
  pipelineNames: string[]
  mcpServers?: Record<string, McpServerDefinition>
  focusStep?: string
  /** False when the pipeline branches: the list order then isn't the run order. */
  canReorder?: boolean
  /** Returns whether the step moved. */
  onMoveStep: (from: number, to: number) => boolean
  onAddStep: (step: PipelineStep) => void
  onUpdateStep: (index: number, step: PipelineStep) => void
  onDeleteStep: (index: number) => void
}

export function PipelineCanvas({
  pipelineName,
  steps,
  pipelineNames,
  mcpServers,
  focusStep,
  canReorder = true,
  onMoveStep,
  onAddStep,
  onUpdateStep,
  onDeleteStep
}: PipelineCanvasProps): React.JSX.Element {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null)
  const [highlightedId, setHighlightedId] = useState<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const ids = steps.map((_, i) => `${pipelineName}-step-${i}`)

  // Scroll to and briefly highlight a step requested via ?focusStep=<name>
  useEffect(() => {
    if (focusStep == null) return
    const idx = steps.findIndex((s) => s.name === focusStep)
    if (idx === -1) return
    const targetId = `${pipelineName}-step-${idx}`
    setSelectedIndex(idx)
    const el = document.getElementById(targetId)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightedId(targetId)
    const timer = setTimeout(() => setHighlightedId(null), 1800)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusStep])

  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event
    if (over == null || active.id === over.id) return
    const oldIndex = ids.indexOf(String(active.id))
    const newIndex = ids.indexOf(String(over.id))
    if (oldIndex === -1 || newIndex === -1) return
    if (onMoveStep(oldIndex, newIndex) && selectedIndex === oldIndex) setSelectedIndex(newIndex)
  }

  const selectedStep = selectedIndex != null ? steps[selectedIndex] : null

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* Canvas */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4">
          {steps.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-16">
              <div className="text-[var(--color-text-muted)] mb-2">
                <Bot size={32} className="mx-auto mb-3 opacity-30" />
                <p className="text-sm">No steps yet.</p>
                <p className="text-xs mt-1">Add a step to build your pipeline.</p>
              </div>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                <div className="space-y-2">
                  {steps.map((step, i) => (
                    <SortableStepTile
                      key={ids[i]}
                      id={ids[i] ?? `step-${i}`}
                      step={step}
                      isActive={selectedIndex === i}
                      highlighted={highlightedId === ids[i]}
                      canReorder={canReorder}
                      onSelect={() => setSelectedIndex(selectedIndex === i ? null : i)}
                      onDelete={() => setDeleteIndex(i)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
        {/* Add step button */}
        <div className="p-4 border-t border-[var(--color-border)]">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Plus size={14} />}
            onClick={() => setPickerOpen(true)}
            className="w-full"
          >
            Add Step
          </Button>
        </div>
      </div>

      {/* Step editor panel */}
      {selectedStep != null && selectedIndex != null && (
        <StepEditor
          step={selectedStep}
          index={selectedIndex}
          pipelineNames={pipelineNames}
          mcpServers={mcpServers}
          onChange={(updated) => onUpdateStep(selectedIndex, updated)}
          onClose={() => setSelectedIndex(null)}
        />
      )}

      {/* Step type picker */}
      <StepTypePicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(step) => {
          onAddStep(step)
          setSelectedIndex(steps.length)
        }}
      />

      {/* Delete confirmation */}
      <Dialog open={deleteIndex != null} onOpenChange={(v) => { if (!v) setDeleteIndex(null) }}>
        <DialogContent
          size="sm"
          title="Delete Step"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setDeleteIndex(null)}>Cancel</Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  if (deleteIndex != null) {
                    onDeleteStep(deleteIndex)
                    if (selectedIndex === deleteIndex) setSelectedIndex(null)
                  }
                  setDeleteIndex(null)
                }}
              >
                Delete
              </Button>
            </>
          }
        >
          <div className="text-sm text-text">
            Delete step <strong>{deleteIndex != null ? (steps[deleteIndex]?.name ?? 'this step') : ''}</strong>? This cannot be undone.
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

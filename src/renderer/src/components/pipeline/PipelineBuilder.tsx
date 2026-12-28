import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Play, Plus } from 'lucide-react'
import { PipelineTabs } from './PipelineTabs'
import { RunPipelineDialog } from './RunPipelineDialog'
import { SourceView } from './SourceView'
import { StepPanel } from './StepPanel'
import { StepTypePicker } from './StepTypePicker'
import { GraphCanvas } from './graph/GraphCanvas'
import { EntryPointPanel } from './graph/EntryPointPanel'
import { usePipelineStore } from '../../stores/pipelineStore'
import { useAppStore } from '../../stores/appStore'
import { Button } from '../ui/Button'
import { toast } from '../ui/Toast'
import { Dialog, DialogContent } from '../ui/Dialog'
import { pipelineProblems, withGraph } from '@shared/pipeline-graph'

type ViewMode = 'flow' | 'code'

interface PipelineBuilderProps {
  projectId: string
  projectPath: string
  focusStep?: string
}

export function PipelineBuilder({ projectId, projectPath, focusStep }: PipelineBuilderProps): React.JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('flow')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [starting, setStarting] = useState(false)
  const [removingNodeId, setRemovingNodeId] = useState<string | null>(null)
  const [showGenerate, setShowGenerate] = useState(false)
  const [description, setDescription] = useState('')
  const [generating, setGenerating] = useState(false)
  const { theme } = useAppStore()
  const {
    ast,
    activePipeline,
    conflict,
    load,
    setActivePipeline,
    addStep,
    updateStep,
    deleteStep,
    addPipeline,
    renamePipeline,
    deletePipeline,
    updateGraph,
    setEntryPoints,
    openGeneratedPipeline,
    draft,
    keepDraft,
    resolveConflict,
    convertNodeToPerItem
  } = usePipelineStore()

  useEffect(() => {
    void load(projectPath)
  }, [projectPath, load])

  // M2-06: describe a pipeline in plain text and get back a real, editable
  // graph pipeline opened in the builder as a draft — not saved until kept, and never a crash or a blocked
  // builder: a missing provider or a failed/invalid generation falls back to
  // opening an empty pipeline instead, with a visible toast explaining why.
  async function handleGenerate(): Promise<void> {
    const text = description.trim()
    if (text === '' || generating) return
    setGenerating(true)
    const name = `generated-${Date.now()}`
    try {
      const result = await window.shopfloor.pipeline.generateFromDescription(projectPath, text)
      if (result.ok && result.pipeline != null) {
        openGeneratedPipeline(name, result.pipeline)
        setViewMode('flow')
        toast.success('Here is a draft. Look it over, then keep or discard it.')
      } else {
        openGeneratedPipeline(name, { steps: [], nodes: [], edges: [], entryPoints: [] })
        setViewMode('flow')
        toast.error(result.message ?? 'Pipeline generation failed — build it manually.')
      }
    } catch {
      openGeneratedPipeline(name, { steps: [], nodes: [], edges: [], entryPoints: [] })
      setViewMode('flow')
      toast.error('Pipeline generation failed — build it manually.')
    } finally {
      setGenerating(false)
      setShowGenerate(false)
      setDescription('')
    }
  }

  const current = ast?.pipelines[activePipeline]
  const pipeline = useMemo(() => withGraph(current ?? { steps: [] }), [current])
  const { nodes = [], edges = [], entryPoints = [] } = pipeline
  const pipelineNames = useMemo(() => Object.keys(ast?.pipelines ?? {}), [ast])
  const problems = useMemo(() => pipelineProblems(pipeline, pipelineNames), [pipeline, pipelineNames])
  const selected = nodes.find((n) => n.id === selectedNodeId)
  const firstProblem = nodes.find((n) => problems.has(n.id))
  const cannotRun =
    nodes.length === 0
      ? 'Add a step first'
      : draft === activePipeline
        ? 'Keep the draft first'
        : conflict != null
          ? 'Choose which version of the file to keep first'
          : firstProblem != null
            ? `${firstProblem.name || 'Unnamed step'}: ${problems.get(firstProblem.id)?.[0]}`
            : null
  const removing = nodes.find((n) => n.id === removingNodeId)

  // Node ids repeat between pipelines, so a selection must not carry over.
  useEffect(() => setSelectedNodeId(null), [activePipeline, projectPath])

  // Opened from a run, to look at one step.
  const loaded = ast != null
  useEffect(() => {
    if (!loaded || focusStep == null) return
    const { ast: now, activePipeline: name } = usePipelineStore.getState()
    const node = now?.pipelines[name]?.nodes?.find((n) => n.step.name === focusStep)
    if (node != null) setSelectedNodeId(node.id)
  }, [loaded, focusStep])

  if (ast == null) {
    return (
      <div className="flex items-center justify-center h-full text-[var(--color-text-muted)] text-sm">
        Loading pipeline…
      </div>
    )
  }

  function handlePipelineUpdate(msg: string): void {
    toast.success(msg)
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Conflict banner */}
      {conflict != null && (
        <div className="flex items-center gap-3 px-4 py-2 bg-[var(--color-warning)]/15 border-b border-[var(--color-warning)]/30 text-sm">
          <AlertTriangle size={16} className="text-[var(--color-warning)] shrink-0" />
          <span className="flex-1 text-[var(--color-text)]">
            <strong>Conflict:</strong> shopfloor.yaml was edited on disk while you had unsaved changes.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { resolveConflict('disk'); handlePipelineUpdate('Kept disk version') }}
          >
            Use disk
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { resolveConflict('ui'); handlePipelineUpdate('Kept your changes') }}
          >
            Keep mine
          </Button>
        </div>
      )}

      {/* Header: pipeline tabs + view toggle */}
      <div className="flex items-center justify-between border-b border-[var(--color-border)]">
        <PipelineTabs
          pipelineNames={pipelineNames}
          activePipeline={activePipeline}
          onSelect={setActivePipeline}
          onAdd={addPipeline}
          onRename={renamePipeline}
          onDelete={(name) => {
            deletePipeline(name)
            toast.success(`Pipeline "${name}" deleted`)
          }}
        />
        <div className="flex items-center gap-2 px-4">
          {draft === activePipeline && (
            <>
              <span className="text-xs text-warning">Draft, not saved</span>
              <Button size="sm" variant="outline" onClick={keepDraft}>Keep</Button>
              <Button size="sm" variant="ghost" onClick={() => deletePipeline(draft)}>Discard</Button>
            </>
          )}
          <div role="group" aria-label="View" className="flex">
            {(['flow', 'code'] as const).map((mode) => (
              <Button
                key={mode}
                size="sm"
                variant="ghost"
                aria-pressed={viewMode === mode}
                className={viewMode === mode ? 'text-text underline decoration-2 underline-offset-8' : undefined}
                onClick={() => setViewMode(mode)}
              >
                {mode === 'flow' ? 'Flow' : 'Code'}
              </Button>
            ))}
          </div>
          <Button size="sm" variant="ghost" aria-expanded={showGenerate} onClick={() => setShowGenerate((v) => !v)}>
            Describe a pipeline
          </Button>
          {viewMode === 'flow' && (
            <Button size="sm" variant="outline" leftIcon={<Plus size={14} />} onClick={() => setAdding(true)}>
              Add step
            </Button>
          )}
          <Button
            size="sm"
            leftIcon={<Play size={14} />}
            title={cannotRun ?? undefined}
            onClick={() => {
              if (cannotRun == null) setStarting(true)
              else {
                toast.error(cannotRun)
                if (firstProblem != null) setSelectedNodeId(firstProblem.id)
              }
            }}
          >
            Run
          </Button>
        </div>
      </div>

      {/* Generate-from-description entry point (M2-06) */}
      {showGenerate && (
        <div className="flex items-center gap-2 px-4 py-2 border-b border-[var(--color-border)]">
          <input
            autoFocus
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleGenerate()
            }}
            placeholder="Describe the pipeline you want, e.g. &quot;implement the ticket, run tests, then pause for human review&quot;…"
            className="flex-1 px-3 py-1.5 text-sm bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-md outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
          />
          <Button size="sm" loading={generating} disabled={description.trim() === ''} onClick={() => void handleGenerate()}>
            Generate
          </Button>
        </div>
      )}

      {/* Content */}
      {viewMode === 'flow' && (
        <>
          <div className="min-h-0 flex-1">
            <GraphCanvas
              key={activePipeline}
              nodes={nodes}
              edges={edges}
              problems={problems}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
              onRemoveNode={setRemovingNodeId}
              onChangeGraph={(nextNodes, nextEdges) => updateGraph(activePipeline, nextNodes, nextEdges)}
              onConvertToPerItem={(nodeId) => convertNodeToPerItem(activePipeline, nodeId)}
            />
          </div>
          <div className={`${selected != null ? 'h-[42%]' : 'max-h-[42%]'} shrink-0 overflow-y-auto border-t border-border bg-bg-subtle`}>
            {selected != null ? (
              <StepPanel
                key={selected.id}
                projectPath={projectPath}
                node={selected}
                nodes={nodes}
                edges={edges}
                problems={problems.get(selected.id) ?? []}
                pipelineNames={pipelineNames.filter((name) => name !== activePipeline)}
                mcpServers={ast.mcpServers}
                onChangeStep={(step) => updateStep(activePipeline, selected.id, step)}
                onChangeNode={(node) => updateGraph(activePipeline, nodes.map((n) => (n.id === node.id ? node : n)), edges)}
                onChangePipeline={(edit) => {
                  const next = edit(pipeline)
                  updateGraph(activePipeline, next.nodes ?? [], next.edges ?? [])
                }}
                onRemove={() => setRemovingNodeId(selected.id)}
                onClose={() => setSelectedNodeId(null)}
              />
            ) : (
              <EntryPointPanel
                entryPoints={entryPoints}
                nodes={nodes}
                onChange={(next) => setEntryPoints(activePipeline, next)}
              />
            )}
          </div>
        </>
      )}
      {viewMode === 'code' && (
        <SourceView projectPath={projectPath} theme={theme} revision={ast} locked={conflict != null} />
      )}

      {starting && (
        <RunPipelineDialog
          projectId={projectId}
          pipelineName={activePipeline}
          onClose={() => setStarting(false)}
        />
      )}

      <StepTypePicker
        open={adding}
        anchor={selected ?? nodes.at(-1)}
        onClose={() => setAdding(false)}
        onSelect={(step, placement) => setSelectedNodeId(addStep(activePipeline, step, placement))}
      />

      <Dialog open={removing != null} onOpenChange={(open) => { if (!open) setRemovingNodeId(null) }}>
        <DialogContent
          size="sm"
          title="Remove step"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setRemovingNodeId(null)}>Cancel</Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  if (removing != null) deleteStep(activePipeline, removing.id)
                  setRemovingNodeId(null)
                  setSelectedNodeId(null)
                }}
              >
                Remove
              </Button>
            </>
          }
        >
          <p className="text-sm">
            Remove <strong>{removing?.name}</strong>? The steps before it will lead straight to the steps after it.
          </p>
        </DialogContent>
      </Dialog>
    </div>
  )
}

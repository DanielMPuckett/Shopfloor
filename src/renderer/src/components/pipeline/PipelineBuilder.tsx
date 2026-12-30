import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Play, Plus } from 'lucide-react'
import { FollowedRunBar } from './FollowedRunBar'
import { PipelineTabs } from './PipelineTabs'
import { PipelineLesson } from './PipelineLesson'
import { RunPipelineDialog } from './RunPipelineDialog'
import { SourceView } from './SourceView'
import { StepPanel } from './StepPanel'
import { StepTypePicker } from './StepTypePicker'
import { GraphCanvas, type StepRunState } from './graph/GraphCanvas'
import { EntryPointPanel } from './graph/EntryPointPanel'
import { useAutomaticStarts } from '../../lib/use-automatic-starts'
import { useFollowedRun, type FollowedRun } from '../../lib/use-followed-run'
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
  /** The pipeline to open, and one of its runs to show. */
  openPipeline?: string
  openRun?: string
}

/** How far each step is, for the flowchart. */
function stepStates({ steps, pauses }: FollowedRun): Map<string, StepRunState> {
  const states = new Map<string, StepRunState>()
  for (const { stepName, status, doneBy } of steps.values()) {
    if (status === 'complete') states.set(stepName, { state: 'done', ...(doneBy === 'person' ? { label: 'Done by you' } : {}) })
    else if (status === 'failed' || status === 'running') states.set(stepName, { state: status })
    else states.set(stepName, { state: 'waiting' })
  }
  for (const { stepName } of pauses) states.set(stepName, { state: 'needs-you' })
  return states
}

export function PipelineBuilder({ projectId, projectPath, focusStep, openPipeline, openRun }: PipelineBuilderProps): React.JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('flow')
  const [selection, setSelection] = useState<{ pipeline: string; nodeId: string | null } | null>(null)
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
    restorePipeline,
    updateGraph,
    setEntryPoints,
    openGeneratedPipeline,
    draft,
    keepDraft,
    resolveConflict,
    convertNodeToPerItem
  } = usePipelineStore()

  // Node ids repeat between pipelines, so a selection belongs to one of them.
  const pipelineKey = (name: string): string => `${projectPath}\n${name}`
  const selectedNodeId = selection?.pipeline === pipelineKey(activePipeline) ? selection.nodeId : null
  const setSelectedNodeId = (nodeId: string | null): void => setSelection({ pipeline: pipelineKey(activePipeline), nodeId })

  const { followed, refresh, close } = useFollowedRun(
    projectId,
    projectPath,
    activePipeline,
    openPipeline === activePipeline ? openRun : undefined
  )
  const { starts, setOn, answer } = useAutomaticStarts(projectId, activePipeline)
  const runStates = useMemo(() => (followed != null ? stepStates(followed) : undefined), [followed])

  useEffect(() => {
    void load(projectPath, openPipeline)
  }, [projectPath, openPipeline, load])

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

  // Opened from a run, to look at one step.
  const loaded = ast != null
  useEffect(() => {
    if (!loaded) return
    const { ast: now, activePipeline: active } = usePipelineStore.getState()
    const name = openPipeline ?? active
    const node = focusStep != null ? now?.pipelines[name]?.nodes?.find((n) => n.step.name === focusStep) : undefined
    if (node != null) setSelection({ pipeline: `${projectPath}\n${name}`, nodeId: node.id })
  }, [loaded, focusStep, openPipeline, projectPath])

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
    <div className="flex h-full max-lg:flex-col">
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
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
      <div className="flex flex-wrap items-center justify-between border-b border-[var(--color-border)]">
        <PipelineTabs
          pipelineNames={pipelineNames}
          activePipeline={activePipeline}
          onSelect={setActivePipeline}
          onAdd={addPipeline}
          onRename={(from, to) => {
            renamePipeline(from, to)
            // A start that a person turned on stays on.
            void window.shopfloor.starts.renamePipeline(projectId, from, to)
          }}
          onDelete={(name) => {
            const removed = ast?.pipelines[name]
            const project = projectPath
            deletePipeline(name)
            toast.success(`Pipeline "${name}" deleted`, {
              duration: 10000,
              action:
                removed == null
                  ? undefined
                  : {
                      label: 'Undo',
                      onClick: () => {
                        // The store may have moved to another project since.
                        if (usePipelineStore.getState().projectPath === project) restorePipeline(name, removed)
                      }
                    }
            })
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
              runStates={runStates}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
              onRemoveNode={setRemovingNodeId}
              onChangeGraph={(nextNodes, nextEdges) => updateGraph(activePipeline, nextNodes, nextEdges)}
              onConvertToPerItem={(nodeId) => convertNodeToPerItem(activePipeline, nodeId)}
            />
          </div>
          {followed != null && (
            <FollowedRunBar
              followed={followed}
              projectId={projectId}
              projectPath={projectPath}
              onAnswered={refresh}
              onClose={close}
            />
          )}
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
                lastTry={followed?.steps.get(selected.step.name)}
                projectId={projectId}
                taskId={followed?.run.taskId}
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
                otherPipelines={pipelineNames.filter((name) => name !== activePipeline)}
                starts={starts}
                onSetOn={setOn}
                onAnswer={answer}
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
          onStarted={() => {
            setStarting(false)
            setViewMode('flow')
            refresh()
          }}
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
    <PipelineLesson projectId={projectId} pipelines={ast.pipelines} followed={followed} projectPath={projectPath} />
    </div>
  )
}

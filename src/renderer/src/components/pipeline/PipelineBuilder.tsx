import React, { useEffect, useState } from 'react'
import { Layers, Code2, AlertTriangle, Share2, Sparkles } from 'lucide-react'
import { PipelineTabs } from './PipelineTabs'
import { PipelineCanvas } from './PipelineCanvas'
import { YamlEditor } from './YamlEditor'
import { GraphCanvas } from './graph/GraphCanvas'
import { EntryPointPanel } from './graph/EntryPointPanel'
import { usePipelineStore } from '../../stores/pipelineStore'
import { useAppStore } from '../../stores/appStore'
import { Button } from '../ui/Button'
import { toast } from '../ui/Toast'
import { isSimpleChain } from '@shared/pipeline-graph'

type ViewMode = 'visual' | 'graph' | 'yaml'

interface PipelineBuilderProps {
  projectPath: string
  focusStep?: string
}

export function PipelineBuilder({ projectPath, focusStep }: PipelineBuilderProps): React.JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('visual')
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
    moveStep,
    addStep,
    updateStep,
    deleteStep,
    addPipeline,
    renamePipeline,
    deletePipeline,
    updateGraph,
    setEntryPoints,
    openGeneratedPipeline,
    resolveConflict,
    convertNodeToPerItem
  } = usePipelineStore()

  useEffect(() => {
    void load(projectPath)
  }, [projectPath, load])

  // M2-06: describe a pipeline in plain text and get back a real, editable
  // graph pipeline opened in the builder — never auto-saved (see
  // `openGeneratedPipeline`'s own comment), and never a crash or a blocked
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
        setViewMode('graph')
        toast.success('Pipeline generated — review it, then save when ready.')
      } else {
        openGeneratedPipeline(name, { steps: [], nodes: [], edges: [], entryPoints: [] })
        setViewMode('graph')
        toast.error(result.message ?? 'Pipeline generation failed — build it manually.')
      }
    } catch {
      openGeneratedPipeline(name, { steps: [], nodes: [], edges: [], entryPoints: [] })
      setViewMode('graph')
      toast.error('Pipeline generation failed — build it manually.')
    } finally {
      setGenerating(false)
      setShowGenerate(false)
      setDescription('')
    }
  }

  if (ast == null) {
    return (
      <div className="flex items-center justify-center h-full text-[var(--color-text-muted)] text-sm">
        Loading pipeline…
      </div>
    )
  }

  const pipelineNames = Object.keys(ast.pipelines)
  const currentPipeline = ast.pipelines[activePipeline]
  const currentSteps = currentPipeline?.steps ?? []
  const currentNodes = currentPipeline?.nodes ?? []
  const currentEdges = currentPipeline?.edges ?? []
  const currentEntryPoints = currentPipeline?.entryPoints ?? []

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
        <div className="flex items-center gap-1 px-4">
          <button
            onClick={() => setViewMode('visual')}
            className={`p-1.5 rounded transition-colors ${viewMode === 'visual' ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}
            title="Visual builder"
          >
            <Layers size={16} />
          </button>
          <button
            onClick={() => setViewMode('graph')}
            className={`p-1.5 rounded transition-colors ${viewMode === 'graph' ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}
            title="Graph builder"
          >
            <Share2 size={16} />
          </button>
          <button
            onClick={() => setViewMode('yaml')}
            className={`p-1.5 rounded transition-colors ${viewMode === 'yaml' ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}
            title="YAML editor"
          >
            <Code2 size={16} />
          </button>
          <button
            onClick={() => setShowGenerate((v) => !v)}
            className={`p-1.5 rounded transition-colors ${showGenerate ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}
            title="Generate pipeline from description"
          >
            <Sparkles size={16} />
          </button>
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
      {viewMode === 'visual' && (
        <PipelineCanvas
          pipelineName={activePipeline}
          steps={currentSteps}
          pipelineNames={pipelineNames}
          mcpServers={ast?.mcpServers}
          focusStep={focusStep}
          canReorder={currentPipeline != null && isSimpleChain(currentPipeline)}
          onMoveStep={(from, to) => {
            const moved = moveStep(activePipeline, from, to)
            if (!moved) toast.error("These steps can't run in that order, because what one makes doesn't fit the next.")
            return moved
          }}
          onAddStep={(step) => addStep(activePipeline, step)}
          onUpdateStep={(index, step) => updateStep(activePipeline, index, step)}
          onDeleteStep={(index) => deleteStep(activePipeline, index)}
        />
      )}
      {viewMode === 'graph' && (
        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1 overflow-hidden">
            <GraphCanvas
              nodes={currentNodes}
              edges={currentEdges}
              onChangeGraph={(nodes, edges) => updateGraph(activePipeline, nodes, edges)}
              onConvertToPerItem={(nodeId) => convertNodeToPerItem(activePipeline, nodeId)}
            />
          </div>
          <div className="border-l border-[var(--color-border)] overflow-hidden">
            <EntryPointPanel
              entryPoints={currentEntryPoints}
              nodes={currentNodes}
              onChange={(entryPoints) => setEntryPoints(activePipeline, entryPoints)}
            />
          </div>
        </div>
      )}
      {viewMode === 'yaml' && (
        <YamlEditor
          value={JSON.stringify(ast, null, 2)}
          theme={theme}
          onChange={() => undefined}
        />
      )}
    </div>
  )
}

import React, { useEffect, useState } from 'react'
import { Layers, Code2, AlertTriangle } from 'lucide-react'
import { PipelineTabs } from './PipelineTabs'
import { PipelineCanvas } from './PipelineCanvas'
import { YamlEditor } from './YamlEditor'
import { usePipelineStore } from '../../stores/pipelineStore'
import { useAppStore } from '../../stores/appStore'
import { Button } from '../ui/Button'
import { toast } from '../ui/Toast'

type ViewMode = 'visual' | 'yaml'

interface PipelineBuilderProps {
  projectPath: string
  focusStep?: string
}

export function PipelineBuilder({ projectPath, focusStep }: PipelineBuilderProps): React.JSX.Element {
  const [viewMode, setViewMode] = useState<ViewMode>('visual')
  const { theme } = useAppStore()
  const {
    ast,
    activePipeline,
    conflict,
    load,
    setActivePipeline,
    reorderSteps,
    addStep,
    updateStep,
    deleteStep,
    addPipeline,
    renamePipeline,
    deletePipeline,
    resolveConflict
  } = usePipelineStore()

  useEffect(() => {
    void load(projectPath)
  }, [projectPath, load])

  if (ast == null) {
    return (
      <div className="flex items-center justify-center h-full text-[var(--color-text-muted)] text-sm">
        Loading pipeline…
      </div>
    )
  }

  const pipelineNames = Object.keys(ast.pipelines)
  const currentSteps = ast.pipelines[activePipeline]?.steps ?? []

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
            onClick={() => setViewMode('yaml')}
            className={`p-1.5 rounded transition-colors ${viewMode === 'yaml' ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'}`}
            title="YAML editor"
          >
            <Code2 size={16} />
          </button>
        </div>
      </div>

      {/* Content */}
      {viewMode === 'visual' ? (
        <PipelineCanvas
          pipelineName={activePipeline}
          steps={currentSteps}
          pipelineNames={pipelineNames}
          mcpServers={ast?.mcpServers}
          focusStep={focusStep}
          onReorder={(steps) => reorderSteps(activePipeline, steps)}
          onAddStep={(step) => addStep(activePipeline, step)}
          onUpdateStep={(index, step) => updateStep(activePipeline, index, step)}
          onDeleteStep={(index) => deleteStep(activePipeline, index)}
        />
      ) : (
        <YamlEditor
          value={JSON.stringify(ast, null, 2)}
          theme={theme}
          onChange={() => undefined}
        />
      )}
    </div>
  )
}

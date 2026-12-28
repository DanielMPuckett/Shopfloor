import * as React from 'react'
import { useParams } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { EvaluationRunResult } from '@shared/ipc-types'
import { EvaluationModelPicker } from '@components/EvaluationModelPicker'

// ---------------------------------------------------------------------------
// M5-09 — the evaluation matrix: selects a pipeline + 2 or more candidate
// models (M5-08's EvaluationModelPicker, embedded here — this page owns the
// selection-count footer and "Run evaluation" trigger, per that ticket's own
// "left to M5-09's own page" note) and reports quality/time/usage per model
// in a comparison table. Follows Metrics.tsx's page conventions (useParams
// for :id, useAppStore for the project list, projectPath derived from the
// found project; pipeline names come from the real YAML AST via
// `window.shopfloor.pipeline.load`, same as Metrics.tsx/PipelineBuilder.tsx).
//
// Informational only, per spec non-goal: no row is highlighted as a "winner"
// — every model's quality/time/usage is shown side by side and the developer
// draws their own conclusion.
// ---------------------------------------------------------------------------

function formatDuration(ms: number | null): string {
  if (ms == null) return 'unavailable'
  if (ms < 1000) return `${ms}ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds.toFixed(1)}s`
  return `${(seconds / 60).toFixed(1)}m`
}

function formatTokens(tokens: number | null): string {
  if (tokens == null) return 'unavailable'
  return tokens.toLocaleString()
}

export function Evaluation(): React.JSX.Element {
  const { id: projectId } = useParams<{ id: string }>()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)
  const projectPath = project?.path ?? ''

  const [pipelineNames, setPipelineNames] = React.useState<string[]>([])
  const [selectedPipeline, setSelectedPipeline] = React.useState<string>('')
  const [selectedModels, setSelectedModels] = React.useState<string[]>([])
  const [running, setRunning] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [result, setResult] = React.useState<EvaluationRunResult | null>(null)

  React.useEffect(() => {
    if (!projectPath) return
    window.shopfloor.pipeline
      .load(projectPath)
      .then((ast) => {
        const names = Object.keys(ast.pipelines)
        setPipelineNames(names)
        setSelectedPipeline((prev) => (prev && names.includes(prev) ? prev : names[0] ?? ast.activePipeline ?? 'default'))
      })
      .catch(() => {
        setPipelineNames([])
      })
  }, [projectPath])

  async function handleRunEvaluation(): Promise<void> {
    if (!projectId || !projectPath || !selectedPipeline || selectedModels.length < 2) return
    setRunning(true)
    setError(null)
    setResult(null)
    try {
      const outcome = await window.shopfloor.evaluation.run(projectPath, projectId, selectedPipeline, selectedModels)
      setResult(outcome)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed to run')
    } finally {
      setRunning(false)
    }
  }

  if (!project) {
    return <div className="flex h-full items-center justify-center text-text-muted">Project not found</div>
  }

  const canRun = selectedModels.length >= 2 && !running && selectedPipeline !== ''

  return (
    <div className="flex h-full flex-col">
      <header className="px-6 py-4 border-b border-border flex items-center justify-between">
        <h1 className="text-xl font-semibold text-text">{project.name} — Evaluate</h1>
        {pipelineNames.length > 0 && (
          <select
            aria-label="Pipeline"
            data-testid="evaluation-pipeline-select"
            value={selectedPipeline}
            onChange={(e) => setSelectedPipeline(e.target.value)}
            className="text-sm rounded-md px-2 py-1"
            style={{ background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
          >
            {pipelineNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        <p className="text-xs text-text-muted mb-4 max-w-2xl">
          Runs the selected pipeline once per model, each genuinely overriding every
          invoke-model step for that run only — the pipeline's own saved model fields are never
          changed. Each run executes in its own disposable worktree and counts against this
          project's run-limit/queue like any other run; it never appears on the Board.
        </p>

        <div className="mb-6 max-w-md">
          <EvaluationModelPicker selected={selectedModels} onChange={setSelectedModels} />
        </div>

        <div className="flex items-center gap-3 mb-6">
          <span className="text-xs text-text-muted" data-testid="evaluation-selection-count">
            {selectedModels.length} model{selectedModels.length === 1 ? '' : 's'} selected
            {selectedModels.length === 1 && ' (select at least 2 to compare)'}
          </span>
          <button
            type="button"
            data-testid="run-evaluation-button"
            disabled={!canRun}
            onClick={() => void handleRunEvaluation()}
            className="text-xs font-semibold px-3 py-1.5 rounded-md transition-colors disabled:opacity-40"
            style={{ background: 'var(--color-accent)', color: 'var(--color-on-accent)', border: 'none' }}
          >
            {running ? 'Running evaluation…' : 'Run evaluation'}
          </button>
        </div>

        {error != null && (
          <p role="alert" className="text-sm mb-4" style={{ color: 'var(--color-error)' }}>
            {error}
          </p>
        )}

        {result != null && (
          <div className="overflow-x-auto" data-testid="evaluation-comparison-table">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--color-border)' }}>
                  <th className="text-left py-2 pr-4 text-text-muted font-medium">Model</th>
                  <th className="text-left py-2 pr-4 text-text-muted font-medium">Status</th>
                  <th className="text-left py-2 pr-4 text-text-muted font-medium">Quality</th>
                  <th className="text-left py-2 pr-4 text-text-muted font-medium">Time</th>
                  <th className="text-left py-2 pr-4 text-text-muted font-medium">Input tokens</th>
                  <th className="text-left py-2 pr-4 text-text-muted font-medium">Output tokens</th>
                </tr>
              </thead>
              <tbody>
                {result.results.map((row) => (
                  <tr key={row.runId} style={{ borderBottom: '1px solid var(--color-border)' }}>
                    <td className="py-2 pr-4 text-text font-medium">{row.model}</td>
                    <td className="py-2 pr-4 text-text">{row.status}</td>
                    <td className="py-2 pr-4 text-text">
                      {row.grades.length === 0
                        ? 'unavailable'
                        : row.grades.map((g) => `${g.dimension}: ${g.grade}`).join(', ')}
                    </td>
                    <td className="py-2 pr-4 text-text">{formatDuration(row.durationMs)}</td>
                    <td className="py-2 pr-4 text-text">{formatTokens(row.inputTokens)}</td>
                    <td className="py-2 pr-4 text-text">{formatTokens(row.outputTokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  )
}

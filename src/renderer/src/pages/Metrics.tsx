import * as React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import { Button } from '@components/ui/Button'
import type { PipelineMetrics } from '@shared/ipc-types'

// ---------------------------------------------------------------------------
// M5-03 — effectiveness/efficiency metrics, per pipeline and per node within
// it. Follows ProjectSettings.tsx/QuestBoard.tsx's page conventions
// (useParams for :id, useAppStore for the project list, projectPath derived
// from the found project).
//
// Pipeline picker: pipeline names come from the real YAML AST
// (`window.shopfloor.pipeline.load`), the same source PipelineBuilder.tsx
// uses (`Object.keys(ast.pipelines)`) — not invented here.
//
// Known caveat, surfaced in the UI: `metrics:get-pipeline`'s run resolution
// is currently a project-wide proxy (see metrics-service.ts's top comment
// and .context/questions/2026-12-24T02-00-backend-to-pm-pipeline-attribution.md)
// because nothing persists a pipeline name per run yet. Correct for a
// single-pipeline project; over-inclusive for a project with more than one
// pipeline. This page says so rather than presenting the numbers as if
// they were already scoped correctly.
// ---------------------------------------------------------------------------

function formatPercent(rate: number | null): string {
  if (rate == null) return 'unavailable'
  return `${Math.round(rate * 100)}%`
}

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

function EffectivenessEfficiencyRow({
  label,
  metrics
}: {
  label: string
  metrics: PipelineMetrics | PipelineMetrics['nodes'][number]
}): React.JSX.Element {
  const { effectiveness, efficiency } = metrics
  return (
    <div
      className="rounded-md p-3 flex flex-col gap-2"
      style={{ border: '1px solid var(--color-border)', background: 'var(--color-bg-raised)' }}
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-text">{label}</span>
        <span className="text-xs text-text-muted">{effectiveness.runCount} run(s)</span>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
        <div>
          <span className="text-text-muted">No rework: </span>
          <span className="text-text font-medium">{formatPercent(effectiveness.noReworkRate)}</span>
        </div>
        <div>
          <span className="text-text-muted">Held after merge: </span>
          <span className="text-text font-medium">
            {formatPercent(effectiveness.heldRate)}
            {effectiveness.mergedCount > 0 && (
              <span className="text-text-muted"> ({effectiveness.mergedCount} merged)</span>
            )}
          </span>
        </div>
        <div>
          <span className="text-text-muted">Avg time: </span>
          <span className="text-text font-medium">{formatDuration(efficiency.avgDurationMs)}</span>
        </div>
        <div>
          <span className="text-text-muted">Total time: </span>
          <span className="text-text font-medium">{formatDuration(efficiency.totalDurationMs)}</span>
        </div>
        <div>
          <span className="text-text-muted">Input tokens: </span>
          <span className="text-text font-medium">{formatTokens(efficiency.totalInputTokens)}</span>
        </div>
        <div>
          <span className="text-text-muted">Output tokens: </span>
          <span className="text-text font-medium">{formatTokens(efficiency.totalOutputTokens)}</span>
        </div>
      </div>
    </div>
  )
}

export function Metrics(): React.JSX.Element {
  const navigate = useNavigate()
  const { id: projectId } = useParams<{ id: string }>()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === projectId)

  const [pipelineNames, setPipelineNames] = React.useState<string[]>([])
  const [selectedPipeline, setSelectedPipeline] = React.useState<string>('')
  const [metrics, setMetrics] = React.useState<PipelineMetrics | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const projectPath = project?.path ?? ''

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

  React.useEffect(() => {
    if (!projectId || !projectPath || !selectedPipeline) return
    setLoading(true)
    setError(null)
    window.shopfloor.metrics
      .getPipeline(projectPath, projectId, selectedPipeline)
      .then((result) => setMetrics(result))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load metrics'))
      .finally(() => setLoading(false))
  }, [projectId, projectPath, selectedPipeline])

  if (!project) {
    return <div className="flex h-full items-center justify-center text-text-muted">Project not found</div>
  }

  return (
    <div className="flex h-full flex-col">
      <header className="px-6 py-4 border-b border-border flex items-center justify-between">
        <h1 className="text-xl font-semibold text-text">{project.name} — Metrics</h1>
        <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => navigate(`/projects/${project.id}/improvement`)}>
          Grade history
        </Button>
        {pipelineNames.length > 0 && (
          <select
            aria-label="Pipeline"
            data-testid="metrics-pipeline-select"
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
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        <p className="text-xs text-text-muted mb-4 max-w-2xl">
          These numbers cover only runs of the selected pipeline. Older runs, from before
          Shopfloor recorded which pipeline a run used, are not included.
        </p>
        {error != null && <p className="text-sm mb-4" style={{ color: 'var(--color-error)' }}>{error}</p>}
        {loading ? (
          <p className="text-sm text-text-muted">Loading metrics…</p>
        ) : metrics == null ? (
          <p className="text-sm text-text-muted">No pipeline selected.</p>
        ) : (
          <div className="flex flex-col gap-6">
            <EffectivenessEfficiencyRow label={`Pipeline: ${metrics.pipelineName}`} metrics={metrics} />
            <div>
              <h2 className="text-sm font-semibold text-text mb-2">Per node</h2>
              {metrics.nodes.length === 0 ? (
                <p className="text-sm text-text-muted">No step history yet for this pipeline.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {metrics.nodes.map((node) => (
                    <EffectivenessEfficiencyRow key={node.stepName} label={node.stepName} metrics={node} />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

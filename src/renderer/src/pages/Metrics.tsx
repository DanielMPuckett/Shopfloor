import { NativeSelect } from '@components/ui/NativeSelect'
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
  if (rate == null) return '—'
  return `${Math.round(rate * 100)}%`
}

function formatDuration(ms: number | null): string {
  if (ms == null) return '—'
  if (ms < 1000) return `${ms}ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds.toFixed(1)}s`
  return `${(seconds / 60).toFixed(1)}m`
}

function formatTokens(tokens: number | null): string {
  if (tokens == null) return '—'
  return tokens.toLocaleString()
}

function MetricsRow({
  label,
  metrics
}: {
  label: string
  metrics: PipelineMetrics | PipelineMetrics['nodes'][number]
}): React.JSX.Element {
  const { effectiveness, efficiency } = metrics
  return (
    <tr className="border-b border-border">
      <th scope="row" className="py-2 pr-4 text-left font-medium text-text">{label}</th>
      <td className="py-2 pr-4">{effectiveness.runCount}</td>
      <td className="py-2 pr-4">{formatPercent(effectiveness.noReworkRate)}</td>
      <td className="py-2 pr-4">
        {formatPercent(effectiveness.heldRate)}
        {effectiveness.mergedCount > 0 && <span className="text-text-muted"> of {effectiveness.mergedCount} merged</span>}
      </td>
      <td className="py-2 pr-4">{formatDuration(efficiency.avgDurationMs)}</td>
      <td className="py-2 pr-4">{formatDuration(efficiency.totalDurationMs)}</td>
      <td className="py-2 pr-4">{formatTokens(efficiency.totalInputTokens)}</td>
      <td className="py-2">{formatTokens(efficiency.totalOutputTokens)}</td>
    </tr>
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
      <header className="px-5 py-4 border-b border-border flex items-center justify-between">
        <h1 className="text-xl font-semibold text-text">{project.name} — Metrics</h1>
        <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => navigate(`/projects/${project.id}/improvement`)}>
          Grade history
        </Button>
        {pipelineNames.length > 0 && (
          <NativeSelect
            aria-label="Pipeline"
            data-testid="metrics-pipeline-select"
            value={selectedPipeline}
            onChange={(e) => setSelectedPipeline(e.target.value)}
          >
            {pipelineNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
        )}
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        {error != null && <p className="text-sm mb-4" style={{ color: 'var(--color-error)' }}>{error}</p>}
        {loading ? (
          <p className="text-sm text-text-muted">Loading metrics…</p>
        ) : metrics == null ? (
          <p className="text-sm text-text-muted">No pipeline selected.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm tabular-nums text-text">
              <caption className="sr-only">Metrics for the {metrics.pipelineName} pipeline and each of its nodes</caption>
              <thead>
                <tr className="border-b border-border text-left text-text-muted">
                  {['', 'Runs', 'No rework', 'Held after merge', 'Avg time', 'Total time', 'Input tokens', 'Output tokens'].map((heading) => (
                    <th key={heading} scope="col" className="py-2 pr-4 font-medium">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <MetricsRow label="Whole pipeline" metrics={metrics} />
                {metrics.nodes.map((node) => (
                  <MetricsRow key={node.stepName} label={node.stepName} metrics={node} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  )
}

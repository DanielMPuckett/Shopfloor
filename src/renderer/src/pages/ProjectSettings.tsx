import * as React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { ToolingConfig, DimensionGrade } from '@shared/ipc-types'
import { errorReason } from '@renderer/lib/error-reason'
import { AuthorizedTargetsSection } from '@components/AuthorizedTargets'
import { ToolServersSection } from '@components/ToolServers'
import { Button } from '@components/ui/Button'
import { toast } from '@components/ui/Toast'

function SelfImprovementSection({ projectPath, onOpenHistory }: { projectPath: string; onOpenHistory: () => void }): React.JSX.Element {
  const [grades, setGrades] = React.useState<DimensionGrade[] | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [grading, setGrading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    window.shopfloor.grading
      .getLatest(projectPath)
      .then((result) => setGrades(result?.grades ?? null))
      .catch((err: unknown) => setError(errorReason(err, 'The grades could not be read')))
      .finally(() => setLoading(false))
  }, [projectPath])

  async function handleRunNow(): Promise<void> {
    setGrading(true)
    setError(null)
    try {
      const result = await window.shopfloor.grading.runNow(projectPath)
      setGrades(result)
    } catch (err) {
      setError(errorReason(err, 'Grading failed'))
    } finally {
      setGrading(false)
    }
  }

  return (
    <div className="max-w-lg mt-8">
      <h2 className="text-sm font-semibold text-text mb-1">Self-Improvement</h2>
      <p className="text-xs text-text-muted mb-4">
        Grades the latest run against the qualities listed under{' '}
        <code className="font-mono text-xs">improvement_loop.dimensions</code> in shopfloor.yaml.
      </p>
      <div className="mb-4 flex gap-2 pt-1">
        <Button size="sm" loading={grading} onClick={() => { void handleRunNow() }}>
          Run improvement now
        </Button>
        <Button variant="outline" size="sm" onClick={onOpenHistory}>
          Grade history
        </Button>
      </div>
      {error != null && <p role="alert" className="mb-2 text-sm" style={{ color: 'var(--color-error)' }}>{error}</p>}
      {loading ? (
        <p className="text-sm text-text-muted">Loading grades…</p>
      ) : grades == null || grades.length === 0 ? error == null && (
        <p className="text-sm text-text-muted">No grades yet for this project.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {grades.map((g) => (
            <div key={g.dimension} className="flex items-start gap-3 text-sm">
              <span className="font-mono font-semibold w-8 shrink-0">{g.grade}</span>
              <div>
                <span className="font-medium text-text">{g.dimension}</span>
                <p className="text-xs text-text-muted">{g.rationale}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function TechDebtToolingSection({ projectPath }: { projectPath: string }): React.JSX.Element {
  const [config, setConfig] = React.useState<ToolingConfig | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    window.shopfloor.techDebt
      .getTooling(projectPath)
      .then(setConfig)
      .catch((err: unknown) => setError(errorReason(err, 'The tools could not be read')))
      .finally(() => setLoading(false))
  }, [projectPath])

  function updateCommand(index: number, command: string): void {
    setConfig((prev) => {
      if (prev == null) return prev
      const tools = prev.tools.slice()
      tools[index] = { ...tools[index], command }
      return { tools }
    })
  }

  async function handleSave(): Promise<void> {
    if (config == null) return
    setSaving(true)
    setError(null)
    try {
      await window.shopfloor.techDebt.saveTooling(projectPath, config)
      toast.success('Saved')
    } catch (err) {
      setError(errorReason(err, 'The tools could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-text-muted">Detecting languages…</p>
  }

  return (
    <div className="max-w-lg">
      <h2 className="text-sm font-semibold text-text mb-4">Tech debt checks</h2>
      {error != null && <p role="alert" className="mb-2 text-sm text-error">{error}</p>}
      {config == null ? null : config.tools.length === 0 ? (
        <p className="text-sm text-text-muted">No supported languages detected in this project.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {config.tools.map((tool, i) => (
            <div key={tool.language} className="flex items-center gap-3">
              <span className="text-xs font-medium text-text-muted w-20 shrink-0 capitalize">
                {tool.language}
              </span>
              <input
                type="text"
                aria-label={`Command for ${tool.language}`}
                value={tool.command}
                onChange={(e) => updateCommand(i, e.target.value)}
                className="flex-1 px-3 py-1.5 text-sm bg-bg-subtle border border-border rounded-md outline-none focus:ring-1 focus:ring-running"
              />
            </div>
          ))}
          <div className="pt-1">
            <Button size="sm" loading={saving} onClick={() => { void handleSave() }}>
              Save
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function RunLimitSection({ projectPath }: { projectPath: string }): React.JSX.Element {
  const [limit, setLimit] = React.useState<number | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    window.shopfloor.runs
      .getLimit(projectPath)
      .then(setLimit)
      .catch((err: unknown) => setError(errorReason(err, 'The run limit could not be read')))
  }, [projectPath])

  async function handleSave(): Promise<void> {
    if (limit == null) return
    setSaving(true)
    setError(null)
    try {
      await window.shopfloor.runs.setLimit(projectPath, limit)
      toast.success('Saved')
    } catch (err) {
      setError(errorReason(err, 'The run limit could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  if (limit == null) {
    return error != null ? (
      <p role="alert" className="mt-8 text-sm text-error">{error}</p>
    ) : (
      <p className="mt-8 text-sm text-text-muted">Loading run limit…</p>
    )
  }

  return (
    <div className="max-w-lg mt-8">
      <h2 className="text-sm font-semibold text-text mb-1">Concurrent Run Limit</h2>
      <p className="text-xs text-text-muted mb-4">
        How many runs can be in progress for this project at the same time. Additional runs are
        queued until a slot frees up.
      </p>
      <div className="flex items-center gap-3">
        <input
          type="number"
          aria-label="Concurrent run limit"
          min={1}
          value={limit}
          onChange={(e) => setLimit(Math.max(1, Number(e.target.value) || 1))}
          className="w-24 px-3 py-1.5 text-sm bg-bg-subtle border border-border rounded-md outline-none focus:ring-1 focus:ring-running"
        />
        <Button size="sm" loading={saving} onClick={() => { void handleSave() }}>
          Save
        </Button>
      </div>
      {error != null && <p role="alert" className="mt-2 text-sm text-error">{error}</p>}
    </div>
  )
}

export function ProjectSettings(): React.JSX.Element {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const projects = useAppStore((s) => s.projects)
  const project = projects.find((p) => p.id === id)

  if (!project) {
    return (
      <div
        className="flex h-full items-center justify-center text-text-muted"
      >
        Project not found
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <header
        className="px-6 py-4 border-b border-border"
      >
        <h1 className="text-xl font-semibold text-text">
          {project.name} — Settings
        </h1>
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        <TechDebtToolingSection projectPath={project.path} />
        <ToolServersSection projectPath={project.path} />
        <AuthorizedTargetsSection projectId={project.id} />
        <RunLimitSection projectPath={project.path} />
        <SelfImprovementSection projectPath={project.path} onOpenHistory={() => navigate(`/projects/${project.id}/improvement`)} />
      </main>
    </div>
  )
}

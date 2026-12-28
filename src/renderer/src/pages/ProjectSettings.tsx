import * as React from 'react'
import { useParams } from 'react-router-dom'
import { useAppStore } from '@stores/appStore'
import type { ToolingConfig, DimensionGrade } from '@shared/ipc-types'
import { Button } from '@components/ui/Button'

function SelfImprovementSection({ projectPath }: { projectPath: string }): React.JSX.Element {
  const [grades, setGrades] = React.useState<DimensionGrade[] | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [grading, setGrading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    void window.shopfloor.grading.getLatest(projectPath).then((result) => {
      setGrades(result?.grades ?? null)
      setLoading(false)
    })
  }, [projectPath])

  async function handleRunNow(): Promise<void> {
    setGrading(true)
    setError(null)
    try {
      const result = await window.shopfloor.grading.runNow(projectPath)
      setGrades(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Grading failed')
    } finally {
      setGrading(false)
    }
  }

  return (
    <div className="max-w-lg mt-8">
      <h2 className="text-sm font-semibold text-text mb-1">Self-Improvement</h2>
      <p className="text-xs text-text-muted mb-4">
        Grades the most recent pipeline run against the dimensions configured in
        shopfloor.yaml&apos;s <code className="font-mono text-xs">improvement_loop.dimensions</code>.
      </p>
      <div className="pt-1 mb-4">
        <Button size="sm" loading={grading} onClick={() => { void handleRunNow() }}>
          Run improvement now
        </Button>
      </div>
      {error != null && <p className="text-sm" style={{ color: 'var(--color-error)' }}>{error}</p>}
      {loading ? (
        <p className="text-sm text-text-muted">Loading grades…</p>
      ) : grades == null || grades.length === 0 ? (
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
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    void window.shopfloor.techDebt.getTooling(projectPath).then((c) => {
      setConfig(c)
      setLoading(false)
    })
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
    try {
      await window.shopfloor.techDebt.saveTooling(projectPath, config)
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-text-muted">Detecting languages…</p>
  }

  return (
    <div className="max-w-lg">
      <h2 className="text-sm font-semibold text-text mb-1">Tech-Debt Tooling</h2>
      <p className="text-xs text-text-muted mb-4">
        Auto-detected static-analysis tooling for this project, by language. Edit the command
        for any language if the default doesn&apos;t match your setup.
      </p>
      {config == null || config.tools.length === 0 ? (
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
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    void window.shopfloor.runs.getLimit(projectPath).then((l) => {
      setLimit(l)
      setLoading(false)
    })
  }, [projectPath])

  async function handleSave(): Promise<void> {
    if (limit == null) return
    setSaving(true)
    try {
      await window.shopfloor.runs.setLimit(projectPath, limit)
    } finally {
      setSaving(false)
    }
  }

  if (loading || limit == null) {
    return <p className="text-sm text-text-muted">Loading run limit…</p>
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
    </div>
  )
}

export function ProjectSettings(): React.JSX.Element {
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
        <RunLimitSection projectPath={project.path} />
        <SelfImprovementSection projectPath={project.path} />
      </main>
    </div>
  )
}

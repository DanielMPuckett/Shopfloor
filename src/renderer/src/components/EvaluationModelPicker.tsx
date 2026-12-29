import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@components/ui/Button'
import { Input } from '@components/ui/Input'
import type { EvaluationProviderGroup } from '@shared/ipc-types'

// M5-08: real wiring for the UX designer's throwaway prototype
// (`src/stories/EvaluationModelPicker.stories.tsx`) — same interaction
// model, backed by the real `providers:list-evaluation-models` IPC channel
// instead of mock data. This component owns only the picker itself
// (loading/empty/grouped-checkbox states + selection); the selection-count
// footer and "Run evaluation" action are the embedding evaluation view's
// concern (M5-09), not this component's — see the handoff's "build as a
// reusable component" note.
//
// Key behavior (mirrors the prototype's annotated decisions):
//   - Offline/never-configured providers are absent, not shown-disabled —
//     enforced server-side by the IPC handler, not filtered here.
//   - A provider with exactly one model (Codex/Grok Build today) renders as a
//     single fixed checkable row, never an expandable group.
//   - Multi-model providers (Ollama/Anthropic today) get a group
//     "select all" checkbox in addition to one checkbox per model.

/** Embedding, image and speech models can't run a pipeline step. */
const NOT_CHAT = /embed|image|flux|stable-diffusion|whisper|tts/i

export interface EvaluationModelPickerProps {
  /** Currently selected model ids (`{provider}/{model}` or the bare
   *  provider name for a single-model provider), owned by the caller. */
  selected: string[]
  onChange: (next: string[]) => void
}

export function EvaluationModelPicker({
  selected,
  onChange
}: EvaluationModelPickerProps): React.JSX.Element {
  const [groups, setGroups] = React.useState<EvaluationProviderGroup[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')
  const [open, setOpen] = React.useState<Record<string, boolean>>({})
  const navigate = useNavigate()

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    window.shopfloor.providers
      .listEvaluationModels()
      .then((result) => {
        if (!cancelled) setGroups(result)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load available models')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return (): void => {
      cancelled = true
    }
  }, [])

  const isSelected = (id: string): boolean => selected.includes(id)

  const toggle = (id: string): void => {
    onChange(isSelected(id) ? selected.filter((s) => s !== id) : [...selected, id])
  }

  const toggleGroup = (group: EvaluationProviderGroup, checked: boolean): void => {
    const groupIds = group.models.map((m) => m.id)
    if (checked) {
      onChange(Array.from(new Set([...selected, ...groupIds])))
    } else {
      onChange(selected.filter((s) => !groupIds.includes(s)))
    }
  }

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading available models">
        {[1, 2].map((g) => (
          <div key={g} className="space-y-1.5">
            <div
              className="h-3 rounded animate-pulse"
              style={{ width: 120, backgroundColor: 'var(--color-bg-subtle)' }}
            />
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-8 rounded animate-pulse"
                style={{ backgroundColor: 'var(--color-bg-subtle)', opacity: 0.6 }}
              />
            ))}
          </div>
        ))}
      </div>
    )
  }

  if (error != null) {
    return (
      <p role="alert" className="text-sm" style={{ color: 'var(--color-error)' }}>
        {error}
      </p>
    )
  }

  if (groups.length === 0) {
    return (
      <div className="text-center py-8 px-4">
        <p className="text-sm font-medium text-text mb-1">No models available</p>
        <p className="text-xs text-text-muted mb-3">
          No configured provider is currently online. Evaluation needs at least one reachable
          provider.
        </p>
        <Button size="sm" variant="outline" onClick={() => navigate('/settings')}>
          Open Settings
        </Button>
      </div>
    )
  }

  const words = query.trim().toLowerCase()
  const shown = groups
    .map((group) => ({
      ...group,
      models: group.models.filter(
        (m) => !NOT_CHAT.test(m.id) && `${group.label} ${m.label}`.toLowerCase().includes(words)
      )
    }))
    .filter((group) => group.models.length > 0)

  return (
    <div className="space-y-3" data-testid="evaluation-model-picker">
      <Input
        type="search"
        aria-label="Search models"
        placeholder="Search models"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {shown.length === 0 && <p className="text-sm text-text-muted">No models match “{query}”.</p>}
      {shown.map((group) => {
        if (group.singleModel) {
          const model = group.models[0]
          if (model == null) return null
          return (
            <label
              key={group.id}
              className="flex items-center gap-2 px-1 py-1.5 text-sm cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={isSelected(model.id)}
                onChange={() => toggle(model.id)}
                className="shrink-0"
              />
              <span className="text-text">{group.label}</span>
              <span className="text-xs text-text-muted">(fixed model)</span>
            </label>
          )
        }

        const groupIds = group.models.map((m) => m.id)
        const allChecked = groupIds.length > 0 && groupIds.every((id) => isSelected(id))
        const someChecked = groupIds.some((id) => isSelected(id)) && !allChecked

        return (
          <details
            key={group.id}
            open={words !== '' || (open[group.id] ?? (shown.length === 1 || groupIds.some(isSelected)))}
            onToggle={(e) => {
              const now = e.currentTarget.open
              if (words === '') setOpen((prev) => ({ ...prev, [group.id]: now }))
            }}
          >
            <summary className="cursor-pointer py-1 text-sm font-semibold text-text-muted">
              {group.label} ({group.models.length})
            </summary>
            <label className="flex items-center gap-2 px-1 py-1 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={allChecked}
                ref={(el) => {
                  if (el) el.indeterminate = someChecked
                }}
                onChange={(e) => toggleGroup(group, e.target.checked)}
                className="shrink-0"
              />
              <span className="text-xs text-text-muted">Select all</span>
            </label>
            <div className="pl-6 space-y-0.5">
              {group.models.map((model) => (
                <label
                  key={model.id}
                  className="flex items-center gap-2 px-1 py-1 text-sm cursor-pointer select-none rounded hover:bg-bg-subtle"
                >
                  <input
                    type="checkbox"
                    checked={isSelected(model.id)}
                    onChange={() => toggle(model.id)}
                    className="shrink-0"
                  />
                  <span className="text-text truncate">{model.label}</span>
                </label>
              ))}
            </div>
          </details>
        )
      })}
    </div>
  )
}

/**
 * THROWAWAY DESIGN — not for production
 *
 * What this shows: Multi-select model picker for the evaluation flow (M5-08/M5-09).
 *   The user ticks 2+ models (optionally spanning multiple providers) and triggers an
 *   "evaluate" run that executes the pipeline once per selected model.
 *
 * User flow this anchors:
 *   1. User opens the evaluation view for a pipeline and sees this picker.
 *   2. Picker calls (in the real app) `providers:list-evaluation-models`, which combines
 *      `ProviderRegistry.getStatuses()` with each online provider's `listModels()`.
 *   3. While that's in flight, the picker shows a loading skeleton (no stale/empty flash).
 *   4. Only providers reported *online* render at all — an offline or never-configured
 *      provider is entirely absent, not shown-disabled. (Different from the single-select
 *      ModelDropdown used in step authoring, which shows offline providers with a warning —
 *      see "Key decisions" below for why this picker diverges from that precedent.)
 *   5. Codex and Grok Build each render as a single fixed, checkable row (their one placeholder
 *      "model") — never an expandable group, since they have no sub-models to choose from.
 *   6. Ollama and Anthropic render as real multi-model groups with a checkbox per model.
 *   7. A footer tracks selection count. "Run evaluation" is disabled below 2 selections,
 *      since the evaluation matrix (M5-09) only makes sense comparing 2+ models.
 *   8. If every provider goes offline mid-session (e.g. the polling sweep notices a dropped
 *      connection) the picker re-renders empty with a "configure providers" CTA, same as the
 *      zero-providers-configured case — the user shouldn't have to distinguish "never
 *      configured" from "temporarily unreachable" here, just see there's nothing to pick.
 *
 * Key decisions:
 *   - Hide offline providers entirely, don't show-with-warning. The ticket's acceptance
 *     criterion is explicit ("an offline or never-configured provider cannot be selected")
 *     and the QA note tests for disappearance ("toggle a provider offline and confirm it
 *     disappears from the picker") — so unlike ModelDropdown.stories.tsx's authoring-time
 *     picker (where showing-with-warning helps you notice a drifted saved value), there is
 *     no saved state here to explain. An evaluation run is started fresh each time, so a
 *     model you can't actually reach right now should just not be an option.
 *   - Checkboxes, not a dropdown — this is explicitly multi-select and the whole list
 *     (typically 2-4 providers, a handful of models each) is short enough to show inline
 *     without a disclosure affordance costing more than it saves.
 *   - Grouped by provider with a group-select-all checkbox — evaluating "every Anthropic
 *     model" is a plausible single action; forcing one-by-one ticking for that case adds
 *     friction with no benefit.
 *   - Codex/Grok Build rows have no checkbox-all affordance (just a single row) since they are
 *     not groups — rendering them as a one-item group with a redundant "select all" would be
 *     visual noise for a control that only ever toggles one thing.
 *   - Selection count + a live-disabled primary action in the footer (vs. a toast on submit
 *     attempt) — "you need one more" is clearer as an always-visible state than a rejected
 *     click.
 *   - Loading state is a skeleton shaped like the real grouped list (not a spinner) so the
 *     layout doesn't jump when real data lands — this list can take a beat since Ollama's
 *     listModels() is a live network call.
 *
 * Open questions for the backend engineer:
 *   - Should there be a per-provider or global cap on selected models (cost/time control
 *     before M5-09 queues N runs)? Not modeled here — currently unlimited.
 *   - Should a provider that goes offline *while* its models are already selected silently
 *     drop that selection, or should the evaluation view surface "N selected models are no
 *     longer available, re-pick"? This prototype only covers the picker's own initial-load
 *     view, not a live transition after selection — flagging it since M5-09 is the real
 *     consumer and needs to decide what "run evaluation" does with a stale selection.
 *   - Exact model id format returned by `listModels()` per provider — mocked here as
 *     `{provider}/{model}` for Ollama/Anthropic and a bare provider name for Codex/Grok Build;
 *     confirm against the real `Provider.listModels()` return shape in provider-types.ts.
 *   - Should the "select all in group" checkbox exist for Anthropic/Ollama, or is per-model
 *     ticking preferred to avoid accidentally queuing a lot of runs? Included here as an
 *     affordance worth considering, not a hard recommendation.
 *
 * Variants to consider:
 *   - A rough cost/time estimate next to the selection count ("4 models · ~12 runs of this
 *     pipeline's step count") once M5-04/05/06 usage data is available to estimate from.
 *   - Collapsing a provider group once its models exceed some threshold (not needed yet —
 *     Ollama in these mocks tops out around 6 local models).
 */

import React from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Settings } from 'lucide-react'

// ---------------------------------------------------------------------------
// Types (mirror the shapes the real `providers:list-evaluation-models` IPC
// channel is expected to return — see ipc-types.ts ProviderStatus and
// provider-types.ts Provider.listModels for the actual source shapes)
// ---------------------------------------------------------------------------

interface EvalModelEntry {
  id: string
  label: string
}

interface EvalProviderGroup {
  id: string
  label: string
  /** true for Codex/Grok Build — single fixed row, no group-select-all, no per-model list */
  singleModel: boolean
  models: EvalModelEntry[]
}

// ---------------------------------------------------------------------------
// Loading skeleton — same shape as the real grouped list
// ---------------------------------------------------------------------------

function PickerSkeleton(): React.JSX.Element {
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

// ---------------------------------------------------------------------------
// Empty state — no provider currently online
// ---------------------------------------------------------------------------

function NoProvidersAvailable(): React.JSX.Element {
  return (
    <div className="text-center py-8 px-4">
      <p className="text-sm font-medium text-text mb-1">No models available</p>
      <p className="text-xs text-text-muted mb-3">
        No configured provider is currently online. Evaluation needs at least one reachable
        provider.
      </p>
      <button
        type="button"
        className="inline-flex items-center gap-1.5 text-xs font-medium mx-auto"
        style={{ color: 'var(--color-accent)' }}
      >
        <Settings size={12} />
        Open Settings to configure providers
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Multi-select picker
// ---------------------------------------------------------------------------

function EvaluationModelPicker({
  groups,
  selected,
  onChange
}: {
  groups: EvalProviderGroup[]
  selected: string[]
  onChange: (next: string[]) => void
}): React.JSX.Element {
  const isSelected = (id: string): boolean => selected.includes(id)

  const toggle = (id: string): void => {
    onChange(isSelected(id) ? selected.filter((s) => s !== id) : [...selected, id])
  }

  const toggleGroup = (group: EvalProviderGroup, checked: boolean): void => {
    const groupIds = group.models.map((m) => m.id)
    if (checked) {
      onChange(Array.from(new Set([...selected, ...groupIds])))
    } else {
      onChange(selected.filter((s) => !groupIds.includes(s)))
    }
  }

  if (groups.length === 0) {
    return <NoProvidersAvailable />
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => {
        if (group.singleModel) {
          const model = group.models[0]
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
          <div key={group.id}>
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
              <span
                className="text-xs font-semibold uppercase tracking-wide"
                style={{ color: 'var(--color-text-muted)' }}
              >
                {group.label}
              </span>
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
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Evaluation panel frame — picker + footer with selection count / primary action
// ---------------------------------------------------------------------------

function EvaluationPanelFrame({
  groups,
  initialSelected,
  loading = false
}: {
  groups: EvalProviderGroup[]
  initialSelected: string[]
  loading?: boolean
}): React.JSX.Element {
  const [selected, setSelected] = React.useState<string[]>(initialSelected)
  const canRun = selected.length >= 2

  return (
    <div className="bg-bg h-screen flex items-start justify-center pt-16 px-4">
      <div
        className="w-full rounded-lg border p-5"
        style={{
          maxWidth: 420,
          borderColor: 'var(--color-border)',
          backgroundColor: 'var(--color-bg)'
        }}
      >
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-text">Evaluate pipeline</h3>
          <p className="text-xs text-text-muted mt-0.5">
            Select 2 or more models to run this pipeline once per model and compare quality,
            time, and cost.
          </p>
        </div>

        <div style={{ maxHeight: 360, overflowY: 'auto' }}>
          {loading ? (
            <PickerSkeleton />
          ) : (
            <EvaluationModelPicker groups={groups} selected={selected} onChange={setSelected} />
          )}
        </div>

        <div
          className="flex items-center justify-between pt-3 mt-3 border-t"
          style={{ borderColor: 'var(--color-border)' }}
        >
          <span className="text-xs text-text-muted">
            {loading
              ? 'Checking providers…'
              : `${selected.length} model${selected.length === 1 ? '' : 's'} selected`}
          </span>
          <button
            type="button"
            disabled={!canRun}
            className="text-sm font-medium rounded-md px-3 py-1.5"
            style={{
              backgroundColor: canRun ? 'var(--color-accent)' : 'var(--color-bg-subtle)',
              color: canRun ? 'var(--color-bg)' : 'var(--color-text-muted)',
              cursor: canRun ? 'pointer' : 'not-allowed'
            }}
            title={canRun ? undefined : 'Select at least 2 models to run an evaluation'}
          >
            Run evaluation
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Mock data sets
// ---------------------------------------------------------------------------

const GROUPS_TWO_PROVIDERS_ONLINE: EvalProviderGroup[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    singleModel: false,
    models: [
      { id: 'anthropic/claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'anthropic/claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'anthropic/claude-haiku-5-5', label: 'Claude Haiku 5.5' }
    ]
  },
  {
    id: 'ollama',
    label: 'Ollama',
    singleModel: false,
    models: [
      { id: 'ollama/llama3.2', label: 'llama3.2' },
      { id: 'ollama/codellama', label: 'codellama' }
    ]
  }
]

const GROUPS_ALL_FOUR_ONLINE: EvalProviderGroup[] = [
  ...GROUPS_TWO_PROVIDERS_ONLINE,
  {
    id: 'codex',
    label: 'Codex',
    singleModel: true,
    models: [{ id: 'codex', label: 'Codex' }]
  },
  {
    id: 'grok',
    label: 'Grok Build',
    singleModel: true,
    models: [{ id: 'grok', label: 'Grok Build' }]
  }
]

// Ollama offline: its group is entirely absent, not shown-disabled — per the
// handoff's acceptance criterion and QA note. Codex/Grok Build still fixed single rows.
const GROUPS_OLLAMA_OFFLINE: EvalProviderGroup[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    singleModel: false,
    models: [
      { id: 'anthropic/claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'anthropic/claude-haiku-5-5', label: 'Claude Haiku 5.5' }
    ]
  },
  {
    id: 'grok',
    label: 'Grok Build',
    singleModel: true,
    models: [{ id: 'grok', label: 'Grok Build' }]
  }
]

// Live Ollama /api/tags returning a longer local model list, to check the
// scroll container behaves once a group gets long.
const GROUPS_OLLAMA_MANY_MODELS: EvalProviderGroup[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    singleModel: false,
    models: [
      { id: 'ollama/llama3.2', label: 'llama3.2' },
      { id: 'ollama/llama3.2-vision', label: 'llama3.2-vision' },
      { id: 'ollama/codellama', label: 'codellama' },
      { id: 'ollama/mistral', label: 'mistral' },
      { id: 'ollama/mixtral', label: 'mixtral' },
      { id: 'ollama/deepseek-coder-v2', label: 'deepseek-coder-v2' },
      { id: 'ollama/qwen2.5-coder', label: 'qwen2.5-coder' }
    ]
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    singleModel: false,
    models: [{ id: 'anthropic/claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }]
  }
]

const GROUPS_NONE_ONLINE: EvalProviderGroup[] = []

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  // Drawn by hand before the component existed, so Claude must not copy it
  tags: ['!manifest'],
  title: 'Sprint5/EvaluationModelPicker',
  parameters: { layout: 'fullscreen' }
}

export default meta

// ---------------------------------------------------------------------------
// Stories — one per state called out in the handoff / spec
// ---------------------------------------------------------------------------

export const Loading: StoryObj = {
  name: 'Loading — checking provider statuses',
  render: () => <EvaluationPanelFrame groups={[]} initialSelected={[]} loading />
}

export const NoSelectionYet: StoryObj = {
  name: 'Two providers online — nothing selected',
  render: () => <EvaluationPanelFrame groups={GROUPS_TWO_PROVIDERS_ONLINE} initialSelected={[]} />
}

export const AllFourProvidersOnline: StoryObj = {
  name: 'All four providers online (Codex/Grok Build as fixed rows)',
  render: () => <EvaluationPanelFrame groups={GROUPS_ALL_FOUR_ONLINE} initialSelected={[]} />
}

export const AllFourProvidersOnlineDark: StoryObj = {
  name: 'All four providers online (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <EvaluationPanelFrame groups={GROUPS_ALL_FOUR_ONLINE} initialSelected={[]} />
}

export const OneModelSelected: StoryObj = {
  name: 'One model selected — Run evaluation still disabled',
  render: () => (
    <EvaluationPanelFrame
      groups={GROUPS_TWO_PROVIDERS_ONLINE}
      initialSelected={['anthropic/claude-sonnet-5-5']}
    />
  )
}

export const TwoModelsSelected: StoryObj = {
  name: 'Two models selected — Run evaluation enabled',
  render: () => (
    <EvaluationPanelFrame
      groups={GROUPS_TWO_PROVIDERS_ONLINE}
      initialSelected={['anthropic/claude-sonnet-5-5', 'ollama/llama3.2']}
    />
  )
}

export const WholeGroupSelected: StoryObj = {
  name: 'Group select-all — every Anthropic model ticked',
  render: () => (
    <EvaluationPanelFrame
      groups={GROUPS_TWO_PROVIDERS_ONLINE}
      initialSelected={[
        'anthropic/claude-opus-5-5',
        'anthropic/claude-sonnet-5-5',
        'anthropic/claude-haiku-5-5'
      ]}
    />
  )
}

export const OllamaOffline: StoryObj = {
  name: 'Ollama offline — its group has disappeared entirely',
  render: () => <EvaluationPanelFrame groups={GROUPS_OLLAMA_OFFLINE} initialSelected={[]} />
}

export const OllamaManyLocalModels: StoryObj = {
  name: 'Ollama with many local models — scroll check',
  render: () => <EvaluationPanelFrame groups={GROUPS_OLLAMA_MANY_MODELS} initialSelected={[]} />
}

export const NoProvidersOnline: StoryObj = {
  name: 'No providers online — empty state with Settings CTA',
  render: () => <EvaluationPanelFrame groups={GROUPS_NONE_ONLINE} initialSelected={[]} />
}

export const NoProvidersOnlineDark: StoryObj = {
  name: 'No providers online (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <EvaluationPanelFrame groups={GROUPS_NONE_ONLINE} initialSelected={[]} />
}

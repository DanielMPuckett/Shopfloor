/**
 * THROWAWAY DESIGN — not for production
 *
 * What this shows: Grouped model dropdown for invoke-model step editor (S4-06).
 *   Providers as group headers with status dots; models listed beneath each group.
 *
 * Key decisions:
 *   - Grouped list rather than a flat list — 15+ models across 4 providers gets
 *     unnavigable fast without grouping. Group headers carry the status signal so
 *     the user immediately understands which providers are available.
 *   - Status dot on group header (not per-model) — avoids visual noise. Models
 *     from offline providers show a warning icon to explain why they can't be used.
 *   - Selected value shown as "model name · provider badge" — keeps the step editor
 *     compact and answers "which provider" without opening the dropdown.
 *   - Offline provider models are NOT hidden — hiding them forces the user to wonder
 *     why a model they configured is gone. Show with warning instead.
 *   - "Configure providers in Settings" call-to-action when nothing is configured —
 *     avoids a confusing empty dropdown with no explanation.
 *
 * Open questions:
 *   - Should models from offline providers be selectable? (Currently: yes, with warning on save.)
 *   - Should the dropdown show model descriptions / context windows?
 *   - Should Grok Build/Codex show as a single "model" entry or be excluded from this dropdown?
 *     (They don't have model choices — they're the model.)
 *
 * Variants to consider:
 *   - Search/filter input inside the dropdown (once model count grows)
 *   - Favourite/recently used section at the top
 */

import type { Meta, StoryObj } from '@storybook/react-vite'
import React from 'react'
import { ChevronDown, AlertTriangle, Settings } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { Badge } from '@components/ui/Badge'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ModelEntry {
  id: string
  label: string
  offline?: boolean
}

interface ProviderGroup {
  id: string
  label: string
  online: boolean
  models: ModelEntry[]
}

// ---------------------------------------------------------------------------
// Status dot (inline — tiny)
// ---------------------------------------------------------------------------

function Dot({ online }: { online: boolean }): React.JSX.Element {
  return (
    <span
      className="inline-block rounded-full shrink-0"
      style={{
        width: 7,
        height: 7,
        backgroundColor: online ? 'var(--color-success)' : 'var(--color-error)'
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Grouped model dropdown
// ---------------------------------------------------------------------------

function ModelDropdown({
  groups,
  selected,
  onChange
}: {
  groups: ProviderGroup[]
  selected: string | null
  onChange: (id: string) => void
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false)

  const allModels = groups.flatMap((g) => g.models.map((m) => ({ ...m, provider: g.label, providerOnline: g.online })))
  const selectedEntry = allModels.find((m) => m.id === selected)

  const hasAnyModels = groups.some((g) => g.models.length > 0)

  return (
    <div className="relative">
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        style={{
          borderColor: 'var(--color-border)',
          backgroundColor: 'var(--color-bg)',
          color: selectedEntry != null ? 'var(--color-text)' : 'var(--color-text-muted)'
        }}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selectedEntry != null ? (
            <>
              <span className="truncate">{selectedEntry.label}</span>
              {selectedEntry.offline === true && (
                <AlertTriangle size={12} style={{ color: 'var(--color-warning)', flexShrink: 0 }} />
              )}
              <Badge variant="default" size="sm" className="shrink-0">{selectedEntry.provider}</Badge>
            </>
          ) : (
            <span>Select a model…</span>
          )}
        </span>
        <ChevronDown size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
      </button>

      {/* Dropdown list */}
      {open && (
        <div
          className="absolute z-50 mt-1 w-full rounded-md border shadow-md py-1"
          style={{
            backgroundColor: 'var(--color-bg)',
            borderColor: 'var(--color-border)',
            maxHeight: 320,
            overflowY: 'auto'
          }}
        >
          {!hasAnyModels ? (
            <div className="px-3 py-4 text-center">
              <p className="text-sm text-text-muted mb-2">No providers configured</p>
              <button
                type="button"
                className="inline-flex items-center gap-1.5 text-xs font-medium"
                style={{ color: 'var(--color-accent)' }}
              >
                <Settings size={12} />
                Open Settings to configure providers
              </button>
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.id}>
                {/* Group header */}
                <div
                  className="flex items-center gap-2 px-3 py-1.5 select-none"
                  style={{ opacity: group.online ? 1 : 0.6 }}
                >
                  <Dot online={group.online} />
                  <span
                    className="text-xs font-semibold uppercase tracking-wide"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    {group.label}
                  </span>
                  {!group.online && (
                    <span
                      className="text-xs rounded px-1 py-0.5 font-medium"
                      style={{ backgroundColor: 'var(--color-bg-subtle)', color: 'var(--color-text-muted)' }}
                    >
                      offline
                    </span>
                  )}
                </div>

                {/* Models */}
                {group.models.map((model) => (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => { onChange(model.id); setOpen(false) }}
                    className="flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors hover:bg-bg-subtle text-left"
                    style={{
                      color: group.online ? 'var(--color-text)' : 'var(--color-text-muted)',
                      backgroundColor: selected === model.id ? 'var(--color-accent-subtle)' : undefined
                    }}
                  >
                    <span className="flex-1 truncate">{model.label}</span>
                    {!group.online && (
                      <AlertTriangle size={12} style={{ color: 'var(--color-warning)', flexShrink: 0 }} />
                    )}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Step editor frame (mimics the real invoke-model editor context)
// ---------------------------------------------------------------------------

function StepEditorFrame({
  groups,
  initialModel
}: {
  groups: ProviderGroup[]
  initialModel: string | null
}): React.JSX.Element {
  const [model, setModel] = React.useState<string | null>(initialModel)

  return (
    <div className="bg-bg h-screen flex items-start justify-center pt-16 px-4">
      <div
        className="w-full rounded-lg border p-5 space-y-4"
        style={{
          maxWidth: 480,
          borderColor: 'var(--color-border)',
          backgroundColor: 'var(--color-bg)'
        }}
      >
        <div>
          <h3 className="text-sm font-semibold text-text">Invoke Model</h3>
          <p className="text-xs text-text-muted mt-0.5">Step name: Run Agent</p>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-text">Model</label>
          <ModelDropdown groups={groups} selected={model} onChange={setModel} />
          {model != null && (
            <p className="text-xs text-text-muted">
              Selected: <code className="font-mono bg-bg-subtle px-1 rounded">{model}</code>
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-text">System prompt</label>
          <textarea
            className="w-full rounded-md border px-3 py-2 text-sm font-mono resize-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            style={{
              borderColor: 'var(--color-border)',
              backgroundColor: 'var(--color-bg)',
              color: 'var(--color-text)',
              height: 80
            }}
            placeholder="You are a skilled software engineer…"
          />
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="outline" size="sm">Cancel</Button>
          <Button size="sm">Save step</Button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Provider group data sets
// ---------------------------------------------------------------------------

const GROUPS_ALL_AVAILABLE: ProviderGroup[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    online: true,
    models: [
      { id: 'ollama/llama3.2', label: 'llama3.2' },
      { id: 'ollama/codellama', label: 'codellama' },
      { id: 'ollama/mistral', label: 'mistral' }
    ]
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    online: true,
    models: [
      { id: 'anthropic/claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'anthropic/claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'anthropic/claude-haiku-5-5', label: 'Claude Haiku 5.5' },
      { id: 'anthropic/claude-sonnet-4-6', label: 'Claude Sonnet 4.6' }
    ]
  },
  {
    id: 'openai',
    label: 'OpenAI',
    online: true,
    models: [
      { id: 'openai/gpt-4o', label: 'GPT-4o' },
      { id: 'openai/gpt-4o-mini', label: 'GPT-4o mini' },
      { id: 'openai/o3', label: 'o3' },
      { id: 'openai/o4-mini', label: 'o4-mini' }
    ]
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    online: true,
    models: [{ id: 'claude-code', label: 'claude code (subscription)' }]
  },
  {
    id: 'grok',
    label: 'Grok Build',
    online: true,
    models: [{ id: 'grok', label: 'grok (subscription)' }]
  }
]

const GROUPS_OLLAMA_OFFLINE: ProviderGroup[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    online: false,
    models: [
      { id: 'ollama/llama3.2', label: 'llama3.2', offline: true },
      { id: 'ollama/codellama', label: 'codellama', offline: true },
      { id: 'ollama/mistral', label: 'mistral', offline: true }
    ]
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    online: true,
    models: [
      { id: 'anthropic/claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'anthropic/claude-haiku-5-5', label: 'Claude Haiku 5.5' }
    ]
  },
  {
    id: 'openai',
    label: 'OpenAI',
    online: true,
    models: [
      { id: 'openai/gpt-4o', label: 'GPT-4o' },
      { id: 'openai/gpt-4o-mini', label: 'GPT-4o mini' }
    ]
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    online: false,
    models: [{ id: 'claude-code', label: 'claude code (subscription)', offline: true }]
  },
  {
    id: 'grok',
    label: 'Grok Build',
    online: false,
    models: [{ id: 'grok', label: 'grok (subscription)', offline: true }]
  }
]

const GROUPS_NONE_CONFIGURED: ProviderGroup[] = []

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------

const meta: Meta = {
  // Drawn by hand before the component existed, so Claude must not copy it
  tags: ['!manifest'],
  title: 'Sprint4/ModelDropdown',
  parameters: { layout: 'fullscreen' }
}

export default meta

// ---------------------------------------------------------------------------
// Stories
// ---------------------------------------------------------------------------

export const AllProvidersAvailable: StoryObj = {
  name: 'All providers available — no selection',
  render: () => <StepEditorFrame groups={GROUPS_ALL_AVAILABLE} initialModel={null} />
}

export const AllProvidersAvailableDark: StoryObj = {
  name: 'All providers available (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <StepEditorFrame groups={GROUPS_ALL_AVAILABLE} initialModel={null} />
}

export const ModelSelected: StoryObj = {
  name: 'Model selected — Anthropic Sonnet',
  render: () => (
    <StepEditorFrame
      groups={GROUPS_ALL_AVAILABLE}
      initialModel="anthropic/claude-sonnet-5-5"
    />
  )
}

export const ModelSelectedDark: StoryObj = {
  name: 'Model selected — Anthropic Sonnet (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => (
    <StepEditorFrame
      groups={GROUPS_ALL_AVAILABLE}
      initialModel="anthropic/claude-sonnet-5-5"
    />
  )
}

export const OllamaOffline: StoryObj = {
  name: 'Ollama offline — Anthropic still available',
  render: () => <StepEditorFrame groups={GROUPS_OLLAMA_OFFLINE} initialModel={null} />
}

export const OllamaOfflineDark: StoryObj = {
  name: 'Ollama offline (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <StepEditorFrame groups={GROUPS_OLLAMA_OFFLINE} initialModel={null} />
}

export const SelectedModelOffline: StoryObj = {
  name: 'Selected model is now offline',
  render: () => (
    <StepEditorFrame
      groups={GROUPS_OLLAMA_OFFLINE}
      initialModel="ollama/llama3.2"
    />
  )
}

export const NoProvidersConfigured: StoryObj = {
  name: 'No providers configured',
  render: () => <StepEditorFrame groups={GROUPS_NONE_CONFIGURED} initialModel={null} />
}

export const NoProvidersConfiguredDark: StoryObj = {
  name: 'No providers configured (dark)',
  parameters: { themes: { themeOverride: 'dark' } },
  render: () => <StepEditorFrame groups={GROUPS_NONE_CONFIGURED} initialModel={null} />
}

import React, { useState } from 'react'
import { Bot, Terminal, TestTube, Hand, GitBranch, Wrench } from 'lucide-react'
import { Dialog, DialogContent } from '../ui/Dialog'
import type { PipelineStep } from '@shared/pipeline-types'

interface StepTypeDefinition {
  type: PipelineStep['type']
  group: 'Agent' | 'Tool' | 'Conditional' | 'Custom'
  label: string
  description: string
  icon: React.ReactNode
  defaultStep: PipelineStep
}

const STEP_TYPES: StepTypeDefinition[] = [
  {
    type: 'invoke-model',
    group: 'Agent',
    label: 'Invoke Model',
    description: 'Send a prompt to an AI model and collect the output',
    icon: <Bot size={18} />,
    defaultStep: { type: 'invoke-model', name: 'invoke-model', model: 'anthropic/claude-sonnet-5-5' }
  },
  {
    type: 'run-shell',
    group: 'Tool',
    label: 'Run Shell',
    description: 'Execute a shell command and capture stdout/stderr',
    icon: <Terminal size={18} />,
    defaultStep: { type: 'run-shell', name: 'run-shell', command: '' }
  },
  {
    type: 'run-tests',
    group: 'Tool',
    label: 'Run Tests',
    description: 'Run the project test suite and report pass/fail',
    icon: <TestTube size={18} />,
    defaultStep: { type: 'run-tests', name: 'run-tests' }
  },
  {
    type: 'human-gate',
    group: 'Tool',
    label: 'Human Gate',
    description: 'Pause for human review before proceeding',
    icon: <Hand size={18} />,
    defaultStep: { type: 'human-gate', name: 'review', prompt: 'Please review before continuing.' }
  },
  {
    type: 'if-grade-below',
    group: 'Conditional',
    label: 'If Grade Below',
    description: 'Branch based on an improvement loop grade threshold',
    icon: <GitBranch size={18} />,
    defaultStep: { type: 'if-grade-below', name: 'grade-check', dimension: '', threshold: 'B' }
  },
  {
    type: 'custom',
    group: 'Custom',
    label: 'Custom Step',
    description: 'Run a custom executable with typed inputs and outputs',
    icon: <Wrench size={18} />,
    defaultStep: { type: 'custom', name: 'custom-step', exec: '' }
  }
]

const GROUPS = ['Agent', 'Tool', 'Conditional', 'Custom'] as const

interface StepTypePickerProps {
  open: boolean
  onClose: () => void
  onSelect: (step: PipelineStep) => void
}

export function StepTypePicker({ open, onClose, onSelect }: StepTypePickerProps): React.JSX.Element {
  const [query, setQuery] = useState('')

  const filtered = STEP_TYPES.filter(
    (d) =>
      d.label.toLowerCase().includes(query.toLowerCase()) ||
      d.description.toLowerCase().includes(query.toLowerCase())
  )

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogContent size="sm" title="Add Step">
        <div className="p-4">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search step types…"
            className="w-full px-3 py-2 text-sm bg-bg-subtle border border-border rounded-md outline-none focus:ring-1 focus:ring-accent mb-4"
          />
          <div className="space-y-4">
            {GROUPS.map((group) => {
              const items = filtered.filter((d) => d.group === group)
              if (items.length === 0) return null
              return (
                <div key={group}>
                  <div className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-2">
                    {group}
                  </div>
                  <div className="space-y-1">
                    {items.map((def) => (
                      <button
                        key={def.type}
                        onClick={() => {
                          onSelect(def.defaultStep)
                          onClose()
                        }}
                        className="w-full flex items-start gap-3 px-3 py-2 rounded-md hover:bg-bg-subtle text-left transition-colors"
                      >
                        <span className="text-accent mt-0.5 shrink-0">{def.icon}</span>
                        <div>
                          <div className="text-sm font-medium text-text">{def.label}</div>
                          <div className="text-xs text-text-muted">{def.description}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
            {filtered.length === 0 && (
              <p className="text-sm text-text-muted text-center py-4">No step types match.</p>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

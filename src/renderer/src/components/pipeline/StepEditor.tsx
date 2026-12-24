import React from 'react'
import { X, Plus, Wrench, Eye, ScanText } from 'lucide-react'
import { supportsVision } from '@shared/vision'
import type {
  PipelineStep,
  InvokeModelStep,
  RunShellStep,
  RunTestsStep,
  HumanGateStep,
  IfGradeBelowStep,
  CustomStep,
  McpServerDefinition
} from '@shared/pipeline-types'

interface StepEditorProps {
  step: PipelineStep
  index: number
  mcpServers?: Record<string, McpServerDefinition>
  pipelineNames: string[]
  onChange: (step: PipelineStep) => void
  onClose: () => void
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="mb-4">
      <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1">{label}</label>
      {children}
    </div>
  )
}

function TextField({
  value,
  onChange,
  placeholder,
  multiline
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  multiline?: boolean
}): React.JSX.Element {
  const cls =
    'w-full px-3 py-1.5 text-sm bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-md)] outline-none focus:ring-1 focus:ring-[var(--color-accent)] resize-none'
  if (multiline) {
    return (
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={3}
        className={cls}
      />
    )
  }
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={cls}
    />
  )
}

function ToggleField({
  value,
  onChange,
  label
}: {
  value: boolean | undefined
  onChange: (v: boolean) => void
  label: string
}): React.JSX.Element {
  return (
    <label className="flex items-center gap-2 cursor-pointer">
      <input
        type="checkbox"
        checked={value ?? false}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-[var(--color-accent)]"
      />
      <span className="text-sm text-[var(--color-text)]">{label}</span>
    </label>
  )
}

// ---------------------------------------------------------------------------
// Tools field — attach configured MCP servers to an invoke-model step.
// Modeled on the ToolAttachment throwaway design
// (.context/designs/mcp-tool-attachment/ToolAttachment.stories.tsx): attached
// servers render as removable chips, "+ Add tool" opens an inline list of
// configured-but-unattached servers. There is no MCP-server-registration UI
// yet (shopfloor.yaml's top-level mcp_servers dict can only be hand-edited),
// so an empty/missing server list degrades to a message rather than blocking.
// ---------------------------------------------------------------------------

function ToolsField({
  attached,
  configured,
  onChange
}: {
  attached: string[]
  configured: Record<string, McpServerDefinition>
  onChange: (names: string[]) => void
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  const addable = Object.keys(configured).filter((name) => !attached.includes(name))

  return (
    <FieldRow label="Tools">
      {attached.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {attached.map((name) => {
            const unavailable = configured[name] == null
            return (
              <span
                key={name}
                className="inline-flex items-center gap-1.5 rounded-full text-xs"
                style={{
                  padding: '3px 8px 3px 10px',
                  backgroundColor: unavailable
                    ? 'color-mix(in srgb, var(--color-error) 10%, transparent)'
                    : 'var(--color-bg-raised)',
                  border: `1px solid ${unavailable ? 'color-mix(in srgb, var(--color-error) 25%, transparent)' : 'var(--color-border)'}`,
                  color: unavailable ? 'var(--color-error)' : 'var(--color-text)'
                }}
              >
                <Wrench size={11} />
                {name}
                <button
                  onClick={() => onChange(attached.filter((n) => n !== name))}
                  aria-label={`Remove tool ${name}`}
                  className="rounded-full hover:opacity-70"
                  style={{ display: 'inline-flex' }}
                >
                  <X size={11} />
                </button>
              </span>
            )
          })}
        </div>
      )}

      {open ? (
        <div
          className="rounded-md text-xs"
          style={{ border: '1px solid var(--color-border)', backgroundColor: 'var(--color-bg-subtle)' }}
        >
          {addable.length === 0 ? (
            <div className="p-3" style={{ color: 'var(--color-text-muted)' }}>
              {Object.keys(configured).length === 0
                ? 'No MCP servers configured yet. Add one under mcp_servers in shopfloor.yaml.'
                : 'All configured servers are already attached.'}
            </div>
          ) : (
            addable.map((name) => (
              <button
                key={name}
                className="flex items-center gap-2 w-full text-left px-3 py-2 hover:opacity-80"
                style={{ color: 'var(--color-text)' }}
                onClick={() => {
                  onChange([...attached, name])
                  setOpen(false)
                }}
              >
                <Wrench size={12} />
                {name}
              </button>
            ))
          )}
        </div>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1 text-xs font-medium"
          style={{ color: 'var(--color-accent)' }}
        >
          <Plus size={12} /> Add tool
        </button>
      )}
    </FieldRow>
  )
}

function InvokeModelEditor({
  step,
  mcpServers,
  onChange
}: {
  step: InvokeModelStep
  mcpServers?: Record<string, McpServerDefinition>
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Model">
        <TextField
          value={step.model}
          onChange={(v) => onChange({ ...step, model: v })}
          placeholder="anthropic/claude-sonnet-5-5"
        />
        <p className="text-xs text-[var(--color-text-muted)] mt-1">
          Format: <code>anthropic/model</code>, <code>ollama/model</code>, <code>codex</code>, or <code>cursor</code>
        </p>
        {step.model.trim().length > 0 && (
          supportsVision(step.model) ? (
            <p className="flex items-center gap-1.5 text-xs mt-1.5" style={{ color: 'var(--color-text-muted)' }}>
              <Eye size={12} /> Supports vision — attached images are sent directly to the model.
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-xs mt-1.5" style={{ color: 'var(--color-text-muted)' }}>
              <ScanText size={12} /> No vision support — attached images are converted to text via OCR.
            </p>
          )
        )}
      </FieldRow>
      <FieldRow label="System Prompt">
        <TextField
          value={step.system_prompt ?? ''}
          onChange={(v) => onChange({ ...step, system_prompt: v || undefined })}
          placeholder="Optional system prompt…"
          multiline
        />
      </FieldRow>
      <ToolsField
        attached={step.mcp_servers ?? []}
        configured={mcpServers ?? {}}
        onChange={(names) => onChange({ ...step, mcp_servers: names.length > 0 ? names : undefined })}
      />
      <ToggleField
        value={step.continue_on_error}
        onChange={(v) => onChange({ ...step, continue_on_error: v })}
        label="Continue on error"
      />
    </>
  )
}

function RunShellEditor({
  step,
  onChange
}: {
  step: RunShellStep
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Command">
        <TextField
          value={step.command}
          onChange={(v) => onChange({ ...step, command: v })}
          placeholder="pnpm build"
          multiline
        />
      </FieldRow>
      <ToggleField
        value={step.continue_on_error}
        onChange={(v) => onChange({ ...step, continue_on_error: v })}
        label="Continue on error"
      />
    </>
  )
}

function RunTestsEditor({
  step,
  onChange
}: {
  step: RunTestsStep
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Test Command (optional)">
        <TextField
          value={step.command ?? ''}
          onChange={(v) => onChange({ ...step, command: v || undefined })}
          placeholder="pnpm test"
        />
      </FieldRow>
      <ToggleField
        value={step.continue_on_error}
        onChange={(v) => onChange({ ...step, continue_on_error: v })}
        label="Continue on error"
      />
    </>
  )
}

function HumanGateEditor({
  step,
  onChange
}: {
  step: HumanGateStep
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Prompt">
        <TextField
          value={step.prompt ?? ''}
          onChange={(v) => onChange({ ...step, prompt: v || undefined })}
          placeholder="Please review before continuing…"
          multiline
        />
      </FieldRow>
      <FieldRow label="Approve Label">
        <TextField
          value={step.approve_label ?? ''}
          onChange={(v) => onChange({ ...step, approve_label: v || undefined })}
          placeholder="Approve"
        />
      </FieldRow>
      <FieldRow label="Reject Label">
        <TextField
          value={step.reject_label ?? ''}
          onChange={(v) => onChange({ ...step, reject_label: v || undefined })}
          placeholder="Reject"
        />
      </FieldRow>
    </>
  )
}

const GRADE_OPTIONS = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D', 'F']

function IfGradeBelowEditor({
  step,
  pipelineNames,
  onChange
}: {
  step: IfGradeBelowStep
  pipelineNames: string[]
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Dimension">
        <TextField
          value={step.dimension}
          onChange={(v) => onChange({ ...step, dimension: v })}
          placeholder="code-quality"
        />
      </FieldRow>
      <FieldRow label="Threshold Grade">
        <select
          value={step.threshold}
          onChange={(e) => onChange({ ...step, threshold: e.target.value })}
          className="w-full px-3 py-1.5 text-sm bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-md)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
        >
          {GRADE_OPTIONS.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
      </FieldRow>
      <FieldRow label="Then Pipeline">
        <select
          value={step.then_pipeline ?? ''}
          onChange={(e) => onChange({ ...step, then_pipeline: e.target.value || undefined })}
          className="w-full px-3 py-1.5 text-sm bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-md)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
        >
          <option value="">— none —</option>
          {pipelineNames.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </FieldRow>
      <FieldRow label="Else Pipeline">
        <select
          value={step.else_pipeline ?? ''}
          onChange={(e) => onChange({ ...step, else_pipeline: e.target.value || undefined })}
          className="w-full px-3 py-1.5 text-sm bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-md)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
        >
          <option value="">— none —</option>
          {pipelineNames.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </FieldRow>
    </>
  )
}

function CustomStepEditor({
  step,
  onChange
}: {
  step: CustomStep
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Executable Path">
        <TextField
          value={step.exec}
          onChange={(v) => onChange({ ...step, exec: v })}
          placeholder="./scripts/my-step.sh"
        />
      </FieldRow>
      <FieldRow label="Timeout (seconds)">
        <input
          type="number"
          value={step.timeout ?? ''}
          onChange={(e) => onChange({ ...step, timeout: e.target.value ? Number(e.target.value) : undefined })}
          placeholder="300"
          className="w-full px-3 py-1.5 text-sm bg-[var(--color-bg-subtle)] border border-[var(--color-border)] rounded-[var(--radius-md)] outline-none focus:ring-1 focus:ring-[var(--color-accent)]"
        />
      </FieldRow>
      <ToggleField
        value={step.continue_on_error}
        onChange={(v) => onChange({ ...step, continue_on_error: v })}
        label="Continue on error"
      />
    </>
  )
}

function stepTypeLabel(type: string): string {
  const map: Record<string, string> = {
    'invoke-model': 'Invoke Model',
    'run-shell': 'Run Shell',
    'run-tests': 'Run Tests',
    'human-gate': 'Human Gate',
    'if-grade-below': 'If Grade Below',
    'custom': 'Custom Step'
  }
  return map[type] ?? type
}

export function StepEditor({ step, index: _index, pipelineNames, mcpServers, onChange, onClose }: StepEditorProps): React.JSX.Element {
  return (
    <div className="w-80 border-l border-[var(--color-border)] bg-[var(--color-bg)] flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)]">
        <div>
          <div className="text-xs font-semibold text-[var(--color-accent)]">{stepTypeLabel(step.type)}</div>
          <div className="text-sm font-medium text-[var(--color-text)]">{step.name || 'Unnamed Step'}</div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-[var(--color-bg-subtle)] text-[var(--color-text-muted)]"
          aria-label="Close step editor"
        >
          <X size={16} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <FieldRow label="Name">
          <TextField
            value={step.name}
            onChange={(v) => onChange({ ...step, name: v })}
            placeholder="step-name"
          />
        </FieldRow>
        {step.type === 'invoke-model' && (
          <InvokeModelEditor step={step as InvokeModelStep} mcpServers={mcpServers} onChange={onChange} />
        )}
        {step.type === 'run-shell' && (
          <RunShellEditor step={step as RunShellStep} onChange={onChange} />
        )}
        {step.type === 'run-tests' && (
          <RunTestsEditor step={step as RunTestsStep} onChange={onChange} />
        )}
        {step.type === 'human-gate' && (
          <HumanGateEditor step={step as HumanGateStep} onChange={onChange} />
        )}
        {step.type === 'if-grade-below' && (
          <IfGradeBelowEditor step={step as IfGradeBelowStep} pipelineNames={pipelineNames} onChange={onChange} />
        )}
        {step.type === 'custom' && (
          <CustomStepEditor step={step as CustomStep} onChange={onChange} />
        )}
      </div>
    </div>
  )
}

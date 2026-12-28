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
  HandoffStep,
  PerItemStep,
  McpServerDefinition
} from '@shared/pipeline-types'

interface StepFieldsProps {
  step: PipelineStep
  mcpServers?: Record<string, McpServerDefinition>
  pipelineNames: string[]
  onChange: (step: PipelineStep) => void
}

function FieldRow({ label, group, children }: { label: string; group?: boolean; children: React.ReactNode }): React.JSX.Element {
  if (group !== true) {
    return (
      <label className="mb-4 block">
        <span className="mb-1 block text-xs font-medium text-text-muted">{label}</span>
        {children}
      </label>
    )
  }
  return (
    <fieldset className="mb-4 min-w-0">
      <legend className="mb-1 text-xs font-medium text-text-muted">{label}</legend>
      {children}
    </fieldset>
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
    <FieldRow label="Tools" group>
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
          Format: <code>anthropic/model</code>, <code>ollama/model</code>, <code>codex</code>, or <code>grok</code>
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

const SELECT_CLASS =
  'w-full px-3 py-1.5 text-sm bg-bg-raised border border-border rounded-md outline-none focus:ring-1 focus:ring-running'

function PipelineSelect({
  label,
  value,
  names,
  onChange
}: {
  label: string
  value: string
  names: string[]
  onChange: (name: string) => void
}): React.JSX.Element {
  return (
    <FieldRow label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={SELECT_CLASS}>
        <option value="">Choose a pipeline</option>
        {/* A name from the file that isn't in the list is shown, not silently replaced. */}
        {value !== '' && !names.includes(value) && <option value={value}>{value}</option>}
        {names.map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </select>
    </FieldRow>
  )
}

function PerItemEditor({
  step,
  pipelineNames,
  onChange
}: {
  step: PerItemStep
  pipelineNames: string[]
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <PipelineSelect
        label="Pipeline to run for each item"
        value={step.subPipelineName}
        names={pipelineNames}
        onChange={(subPipelineName) => onChange({ ...step, subPipelineName })}
      />
      <ToggleField
        value={step.waitForAll}
        onChange={(waitForAll) => onChange({ ...step, waitForAll })}
        label="Wait for all of them"
      />
    </>
  )
}

function HandoffEditor({
  step,
  pipelineNames,
  onChange
}: {
  step: HandoffStep
  pipelineNames: string[]
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      {step.targetProjectPath != null ? (
        // Another project's pipelines aren't known here, so the name is typed.
        <FieldRow label={`Pipeline in ${step.targetProjectPath}`}>
          <TextField
            value={step.targetPipelineName}
            onChange={(targetPipelineName) => onChange({ ...step, targetPipelineName })}
          />
        </FieldRow>
      ) : (
        <PipelineSelect
          label="Next pipeline"
          value={step.targetPipelineName}
          names={pipelineNames}
          onChange={(targetPipelineName) => onChange({ ...step, targetPipelineName })}
        />
      )}
      <ToggleField
        value={step.humanStop}
        onChange={(humanStop) => onChange({ ...step, humanStop })}
        label="Wait for my approval first"
      />
    </>
  )
}

/** The settings of one step. What it is called and what it is connected to are edited elsewhere. */
export function StepFields({ step, pipelineNames, mcpServers, onChange }: StepFieldsProps): React.JSX.Element | null {
  switch (step.type) {
    case 'invoke-model':
      return <InvokeModelEditor step={step as InvokeModelStep} mcpServers={mcpServers} onChange={onChange} />
    case 'run-shell':
      return <RunShellEditor step={step as RunShellStep} onChange={onChange} />
    case 'run-tests':
      return <RunTestsEditor step={step as RunTestsStep} onChange={onChange} />
    case 'human-gate':
      return <HumanGateEditor step={step as HumanGateStep} onChange={onChange} />
    case 'if-grade-below':
      return <IfGradeBelowEditor step={step as IfGradeBelowStep} pipelineNames={pipelineNames} onChange={onChange} />
    case 'per-item':
      return <PerItemEditor step={step as PerItemStep} pipelineNames={pipelineNames} onChange={onChange} />
    case 'handoff':
      return <HandoffEditor step={step as HandoffStep} pipelineNames={pipelineNames} onChange={onChange} />
    case 'custom':
      return <CustomStepEditor step={step as CustomStep} onChange={onChange} />
    default:
      return <p className="text-sm text-text-muted">Shopfloor doesn’t know this kind of step. Edit it in the code view.</p>
  }
}

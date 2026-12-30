import { NativeSelect } from '@components/ui/NativeSelect'
import React from 'react'
import { X, Plus, Wrench, Eye, ScanText } from 'lucide-react'
import { Button } from '@components/ui/Button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@components/ui/DropdownMenu'
import { Hint } from '@components/ui/Hint'
import { StateLabel } from '@components/ui/StateLabel'
import { ToolServerDialog } from '@components/ToolServers'
import { TERMINAL_SERVER } from '@shared/tool-servers'
import { usePipelineStore } from '@renderer/stores/pipelineStore'
import { supportsVision } from '@shared/vision'
import { findTool, findToolAction, toolCall, toolCommand } from '@shared/tools'
import { AgentToolDialog } from './AgentToolDialog'
import { FieldRow } from './FieldRow'
import { LibraryItemsField } from './LibraryItemsField'
import { ModelPicker } from './ModelPicker'
import { SecretsField } from './SecretsField'
import { ToolOptionFields } from './ToolOptionFields'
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
  projectPath: string
  step: PipelineStep
  mcpServers?: Record<string, McpServerDefinition>
  pipelineNames: string[]
  onChange: (step: PipelineStep) => void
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
  label,
  hint
}: {
  value: boolean | undefined
  onChange: (v: boolean) => void
  label: string
  hint?: string
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={value ?? false}
          onChange={(e) => onChange(e.target.checked)}
          className="w-4 h-4 accent-[var(--color-accent)]"
        />
        <span className="text-sm text-[var(--color-text)]">{label}</span>
      </label>
      {hint != null && <Hint label={label.toLowerCase()}>{hint}</Hint>}
    </div>
  )
}

function RunSpaceToggle({ value, onChange, isAgent = false }: { value: boolean | undefined; onChange: (v: true | undefined) => void; isAgent?: boolean }): React.JSX.Element {
  return (
    <ToggleField
      value={value}
      onChange={(v) => onChange(v ? true : undefined)}
      label="Isolated run space"
      hint={
        isAgent
          ? 'The agent’s commands only reach the files and addresses that you allow under Tools. It gets no web search. Tool servers you attach still run outside.'
          : 'The command only reaches the files and addresses that you allow under Tools.'
      }
    />
  )
}

/** What the model of a step may call: actions of Shopfloor's tools, and the project's tool servers. */
function ToolsField({
  projectPath,
  attached,
  configured,
  actions,
  onChange,
  onChangeActions
}: {
  projectPath: string
  attached: string[]
  configured: Record<string, McpServerDefinition>
  /** Shopfloor's own tools, each as `tool/action`. */
  actions: string[]
  onChange: (names: string[]) => void
  onChangeActions: (actions: string[]) => void
}): React.JSX.Element {
  const [adding, setAdding] = React.useState(false)
  const [choosing, setChoosing] = React.useState(false)
  const setToolServers = usePipelineStore((state) => state.setToolServers)
  const known = [...Object.keys(configured), TERMINAL_SERVER]
  const addable = known.filter((name) => !attached.includes(name))

  return (
    <FieldRow label="Tools" group>
      {attached.length + actions.length > 0 && (
        <ul aria-label="Tools of this step" className="mb-2 divide-y divide-border">
          {actions.map((name) => {
            const found = findToolAction(name)
            const label = found != null ? `${found.tool.name}: ${found.action.name}` : name
            return (
              <li key={name} className="flex items-center gap-2 py-1.5 text-sm">
                <Wrench size={12} className="text-text-muted" aria-hidden="true" />
                <span className="flex-1">
                  {label}
                  {found?.action.approval != null && <span className="block text-xs text-text-muted">Asks you each time</span>}
                </span>
                {found == null && <StateLabel state="failed">Not in Shopfloor</StateLabel>}
                <button
                  type="button"
                  onClick={() => onChangeActions(actions.filter((other) => other !== name))}
                  aria-label={`Remove tool ${label}`}
                  className="text-text-muted hover:text-text"
                >
                  <X size={12} />
                </button>
              </li>
            )
          })}
          {attached.map((name) => (
            <li key={name} className="flex items-center gap-2 py-1.5 text-sm">
              <Wrench size={12} className="text-text-muted" aria-hidden="true" />
              <span className="flex-1 truncate">{serverLabel(name)}</span>
              {!known.includes(name) && <StateLabel state="failed">Not in this project</StateLabel>}
              <button
                type="button"
                onClick={() => onChange(attached.filter((other) => other !== name))}
                aria-label={`Remove tool ${serverLabel(name)}`}
                className="text-text-muted hover:text-text"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm">
            <Plus size={12} className="mr-1" aria-hidden="true" />
            Add tool
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => setChoosing(true)}>Shopfloor tool…</DropdownMenuItem>
          {addable.map((name) => (
            <DropdownMenuItem key={name} onSelect={() => onChange([...attached, name])}>{serverLabel(name)}</DropdownMenuItem>
          ))}
          {addable.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={() => setAdding(true)}>New tool server…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {choosing && <AgentToolDialog chosen={actions} onClose={() => setChoosing(false)} onChange={onChangeActions} />}
      {adding && (
        <ToolServerDialog
          projectPath={projectPath}
          servers={configured}
          onClose={() => setAdding(false)}
          onSaved={(name, servers) => {
            setAdding(false)
            setToolServers(servers)
            onChange([...attached, name])
          }}
        />
      )}
    </FieldRow>
  )
}

const serverLabel = (name: string): string => (name === TERMINAL_SERVER ? 'Run commands' : name)

function InvokeModelEditor({
  projectPath,
  step,
  mcpServers,
  onChange
}: {
  projectPath: string
  step: InvokeModelStep
  mcpServers?: Record<string, McpServerDefinition>
  onChange: (s: PipelineStep) => void
}): React.JSX.Element {
  return (
    <>
      <FieldRow label="Model" group>
        <ModelPicker value={step.model} onChange={(model) => onChange({ ...step, model })} />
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
      <LibraryItemsField
        projectPath={projectPath}
        items={step.library ?? []}
        onChange={(items) => onChange({ ...step, library: items.length > 0 ? items : undefined })}
      />
      <FieldRow label="Instructions">
        <TextField
          value={step.system_prompt ?? ''}
          onChange={(v) => onChange({ ...step, system_prompt: v || undefined })}
          multiline
        />
      </FieldRow>
      <ToolsField
        projectPath={projectPath}
        attached={step.mcp_servers ?? []}
        configured={mcpServers ?? {}}
        onChange={(names) => onChange({ ...step, mcp_servers: names.length > 0 ? names : undefined })}
        actions={step.tools ?? []}
        onChangeActions={(names) => onChange({ ...step, tools: names.length > 0 ? names : undefined })}
      />
      <RunSpaceToggle value={step.run_space} onChange={(run_space) => onChange({ ...step, run_space })} isAgent />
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
      <SecretsField type={step.type} secrets={step.secrets ?? {}} onChange={(secrets) => onChange({ ...step, secrets })} />
      <RunSpaceToggle value={step.run_space} onChange={(run_space) => onChange({ ...step, run_space })} />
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
      <SecretsField type={step.type} secrets={step.secrets ?? {}} onChange={(secrets) => onChange({ ...step, secrets })} />
      <RunSpaceToggle value={step.run_space} onChange={(run_space) => onChange({ ...step, run_space })} />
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
        <NativeSelect
          value={step.threshold}
          onChange={(e) => onChange({ ...step, threshold: e.target.value })}
        >
          {GRADE_OPTIONS.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </NativeSelect>
      </FieldRow>
      <FieldRow label="Then Pipeline">
        <NativeSelect
          value={step.then_pipeline ?? ''}
          onChange={(e) => onChange({ ...step, then_pipeline: e.target.value || undefined })}
        >
          <option value="">— none —</option>
          {pipelineNames.map((p) => <option key={p} value={p}>{p}</option>)}
        </NativeSelect>
      </FieldRow>
      <FieldRow label="Else Pipeline">
        <NativeSelect
          value={step.else_pipeline ?? ''}
          onChange={(e) => onChange({ ...step, else_pipeline: e.target.value || undefined })}
        >
          <option value="">— none —</option>
          {pipelineNames.map((p) => <option key={p} value={p}>{p}</option>)}
        </NativeSelect>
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
      <SecretsField type={step.type} secrets={step.secrets ?? {}} onChange={(secrets) => onChange({ ...step, secrets })} />
      <ToggleField
        value={step.continue_on_error}
        onChange={(v) => onChange({ ...step, continue_on_error: v })}
        label="Continue on error"
      />
    </>
  )
}

/** A step that runs a tool: what it does and its settings, instead of the command. */
function ToolStepEditor({ step, onChange }: { step: CustomStep; onChange: (s: PipelineStep) => void }): React.JSX.Element | null {
  const call = toolCall(step)
  const tool = findTool(call?.tool ?? '')
  const action = tool?.actions.find((a) => a.id === call?.action)
  if (call == null || tool == null) return <p className="mb-4 text-sm text-text-muted">{step.exec}</p>
  return (
    <>
      <FieldRow label={`What ${tool.name} does`}>
        <NativeSelect value={action?.id ?? ''} onChange={(e) => onChange({ ...step, exec: toolCommand(tool.id, e.target.value) })}>
          {action == null && <option value="">Choose</option>}
          {tool.actions.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </NativeSelect>
      </FieldRow>
      {action != null && (
        <>
          <p className="-mt-2 mb-4 text-xs text-text-muted">{action.summary}</p>
          <ToolOptionFields
            options={action.options}
            values={call.options}
            onChange={(options) => onChange({ ...step, exec: toolCommand(tool.id, action.id, options) })}
          />
        </>
      )}
      <ToggleField
        value={step.continue_on_error}
        onChange={(v) => onChange({ ...step, continue_on_error: v })}
        label="Continue on error"
      />
    </>
  )
}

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
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a pipeline</option>
        {/* A name from the file that isn't in the list is shown, not silently replaced. */}
        {value !== '' && !names.includes(value) && <option value={value}>{value}</option>}
        {names.map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </NativeSelect>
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
export function StepFields({ projectPath, step, pipelineNames, mcpServers, onChange }: StepFieldsProps): React.JSX.Element | null {
  switch (step.type) {
    case 'invoke-model':
      return <InvokeModelEditor projectPath={projectPath} step={step as InvokeModelStep} mcpServers={mcpServers} onChange={onChange} />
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
      if (toolCall(step) != null) return <ToolStepEditor step={step as CustomStep} onChange={onChange} />
      return <CustomStepEditor step={step as CustomStep} onChange={onChange} />
    default:
      return <p className="text-sm text-text-muted">Shopfloor doesn’t know this kind of step. Edit it in the code view.</p>
  }
}

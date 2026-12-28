import * as React from 'react'
import { useNavigate } from 'react-router-dom'
import { IPC_CHANNELS } from '@shared/ipc-types'
import type { AgentMessage, RunPause, WaveStep, WaveSummary as WaveSummaryData, StoredRecommendation } from '@shared/ipc-types'
import { Bot, Terminal, FlaskConical, Cpu, Zap, UserCheck } from 'lucide-react'
import { WaveSummary } from './WaveSummary'
import { StateLabel, type WorkState } from './ui/StateLabel'
import { RuleOverridesPanel } from './RuleOverridesPanel'
import { toast } from './ui/Toast'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** 'unchanged': every step ran, but the project is as it was. */
type WaveStatus = 'idle' | 'running' | 'complete' | 'unchanged' | 'failed' | 'stopped'
type StepStatus = 'queued' | 'running' | 'complete' | 'failed' | 'blocked'

interface GatePrompt {
  prompt?: string
  approveLabel?: string
  rejectLabel?: string
  // M3-03b: which stop-gate kind this is — only 'manual-takeover' renders
  // the third 'human-resolved' option; every other kind keeps the plain
  // approve/reject control, unchanged.
  kind?: string
}

interface CardState {
  stepName: string
  stepType: string
  status: StepStatus
  inputTokens: number | null
  outputTokens: number | null
  durationMs: number | null
  log: string[]
  images: Array<{ name: string; filePath: string }>
  startedAt: number | null
  gatePrompt?: GatePrompt
  /** What `status` was before the gate opened, to go back to once it is answered. */
  statusBeforeGate?: StepStatus
}

export interface MissionHUDProps {
  /** The run ended without changing the project (`Run.noChanges`). */
  noChanges?: boolean
  runId: string | null
  projectPath: string
  projectId: string
  pipelineName?: string
  taskTitle?: string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STATUS_COLOR: Record<StepStatus, string> = {
  queued: 'var(--color-text-faint)',
  running: 'var(--color-running)',
  complete: 'var(--color-success)',
  failed: 'var(--color-error)',
  blocked: 'var(--color-text-faint)',
}

const LAMP: Record<StepStatus, WorkState> = {
  queued: 'waiting',
  running: 'running',
  complete: 'done',
  failed: 'failed',
  blocked: 'waiting',
}

const STATUS_LABEL: Record<StepStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  complete: 'Done',
  failed: 'Failed',
  blocked: 'Blocked',
}

function StepIcon({ type, size = 20 }: { type: string; size?: number }): React.JSX.Element {
  const props = { size, color: 'currentColor' }
  switch (type) {
    case 'invoke-model': return <Bot {...props} />
    case 'run-shell': return <Terminal {...props} />
    case 'run-tests': return <FlaskConical {...props} />
    case 'human-gate': return <UserCheck {...props} />
    default: return <Cpu {...props} />
  }
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function StepOutputImage({ name, filePath }: { name: string; filePath: string }): React.JSX.Element {
  const [dataUrl, setDataUrl] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    void window.shopfloor.runs.getMessageImage(filePath).then((url) => {
      if (!cancelled) setDataUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [filePath])

  if (dataUrl == null) {
    return <p style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)' }}>Loading {name}…</p>
  }

  return <img src={dataUrl} alt={name} style={{ maxWidth: '100%', height: 'auto', borderRadius: 'var(--radius-md)', border: '1px solid var(--color-border)' }} />
}

/** What a pause without its own prompt is asking. */
const GATE_QUESTION: Record<string, string> = {
  'manual-takeover': 'This step is waiting for you to take over.',
  'risky-action': 'This step is marked as risky. Let it run?',
  'budget-exceeded': 'This run has used its token budget. Continue anyway?',
  'judgment-call': 'This step needs your judgment. Accept the result?',
  'stuck-retry': 'This step keeps failing. Continue anyway?',
  'handoff-stop': 'Start the next pipeline?',
  'file-overlap': 'Another run has changed a file this step wants to write. Continue?',
}

/** Marks `stepName` as waiting on the developer, adding its card if a gate opened before the step started. */
function withPendingGate(cards: Map<string, CardState>, stepName: string, gatePrompt: GatePrompt): Map<string, CardState> {
  const next = new Map(cards)
  const card = next.get(stepName) ?? {
    stepName, stepType: gatePrompt.kind ?? 'unknown', status: 'blocked' as const,
    inputTokens: null, outputTokens: null, durationMs: null, log: [], images: [], startedAt: null,
  }
  next.set(stepName, {
    ...card, status: 'blocked', gatePrompt,
    statusBeforeGate: card.status === 'blocked' ? (card.statusBeforeGate ?? 'running') : card.status,
  })
  return next
}

/** Some gates open after their step has finished, so no later step event would take the buttons away. */
function withoutGate(card: CardState): CardState {
  if (card.gatePrompt == null) return card
  return { ...card, status: card.statusBeforeGate ?? 'running', gatePrompt: undefined, statusBeforeGate: undefined }
}

function pauseToGatePrompt(pause: RunPause): GatePrompt {
  let context: Partial<GatePrompt> = {}
  try {
    context = JSON.parse(pause.contextJson) as Partial<GatePrompt>
  } catch {
    // Unreadable context only loses the custom wording, not the buttons.
  }
  return {
    prompt: context.prompt, approveLabel: context.approveLabel, rejectLabel: context.rejectLabel, kind: pause.gateKind,
  }
}

function waveStepToCardState(ws: WaveStep): CardState {
  return {
    stepName: ws.stepName,
    stepType: ws.stepType,
    status: ws.status,
    inputTokens: ws.inputTokens,
    outputTokens: ws.outputTokens,
    durationMs: ws.durationMs,
    log: [],
    images: [],
    startedAt: ws.startedAt,
  }
}

// ---------------------------------------------------------------------------
// OptimizePanel — inline recommendation panel for a step
// ---------------------------------------------------------------------------

function OptimizePanel({
  projectPath, projectId, stepName, onClose
}: {
  projectPath: string
  projectId: string
  stepName: string
  onClose: () => void
}): React.JSX.Element {
  const [recs, setRecs] = React.useState<StoredRecommendation[] | null>(null)
  const [applying, setApplying] = React.useState<string | null>(null)
  const [showReviewLink, setShowReviewLink] = React.useState(false)
  const navigate = useNavigate()

  async function handleReviewInEditor(): Promise<void> {
    await window.shopfloor.pipeline.load(projectPath)
    navigate(`/projects/${projectId}/pipeline?focusStep=${encodeURIComponent(stepName)}`)
  }

  React.useEffect(() => {
    window.shopfloor.recommendations.list(projectPath, projectId, stepName)
      .then(setRecs)
      .catch(() => setRecs([]))
  }, [projectPath, projectId, stepName])

  async function applyRec(rec: StoredRecommendation): Promise<void> {
    setApplying(rec.id)
    try {
      const ast = await window.shopfloor.pipeline.load(projectPath)
      const pipelineData = ast.pipelines[ast.activePipeline]
      if (pipelineData != null) {
        if (rec.suggestionType === 'model_swap') {
          const payload = rec.actionPayload as { stepName: string; suggestedModel: string }
          const step = pipelineData.steps.find((s) => s.name === payload.stepName)
          if (step != null) {
            (step as Record<string, unknown>).model = payload.suggestedModel
            await window.shopfloor.pipeline.update(projectPath, ast)
          }
        } else if (rec.suggestionType === 'output_caching') {
          const payload = rec.actionPayload as { stepName: string }
          const step = pipelineData.steps.find((s) => s.name === payload.stepName)
          if (step != null) {
            (step as Record<string, unknown>).cache_output = true
            await window.shopfloor.pipeline.update(projectPath, ast)
          }
        }
      }
      await window.shopfloor.recommendations.dismiss(projectPath, rec.id)
      setRecs((prev) => prev?.filter((r) => r.id !== rec.id) ?? [])
      setShowReviewLink(true)
    } finally {
      setApplying(null)
    }
  }

  return (
    <div
      style={{
        padding: '12px 16px',
        background: 'var(--color-bg)',
        borderTop: '1px solid var(--color-border)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <span style={{ fontSize: 'var(--text-2xs)', fontWeight: 700, color: 'var(--color-accent)', }}>
          Optimize
        </span>
        <button
          onClick={onClose}
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--color-text-faint)', fontSize: 'var(--text-sm)', padding: '0 4px',
          }}
        >
          Close
        </button>
      </div>
      {recs == null && (
        <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)' }}>Loading…</div>
      )}
      {recs?.length === 0 && (
        <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)' }}>
          No suggestions yet — complete more runs first.
        </div>
      )}
      {recs?.map((rec) => (
        <div
          key={rec.id}
          style={{
            marginBottom: 8, padding: '8px 10px', borderRadius: 'var(--radius-md)',
            background: 'var(--color-bg-raised)', border: '1px solid var(--color-border)',
          }}
        >
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-text)', marginBottom: 3 }}>
            {rec.title}
          </div>
          <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', marginBottom: 6 }}>
            {rec.description}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {rec.suggestionType !== 'context_window' && (
              <button
                disabled={applying === rec.id}
                onClick={() => { void applyRec(rec) }}
                style={{
                  fontSize: 'var(--text-2xs)', fontWeight: 700, padding: '3px 10px', borderRadius: 'var(--radius-md)',
                  background: 'var(--color-accent)', color: 'var(--color-on-accent)', border: 'none',
                  cursor: applying === rec.id ? 'wait' : 'pointer', opacity: applying === rec.id ? 0.6 : 1,
                }}
              >
                {applying === rec.id ? 'Applying…' : 'Apply'}
              </button>
            )}
            <button
              onClick={() => { void window.shopfloor.recommendations.dismiss(projectPath, rec.id).then(() => {
                setRecs((prev) => prev?.filter((r) => r.id !== rec.id) ?? [])
              }) }}
              style={{
                fontSize: 'var(--text-2xs)', padding: '3px 10px', borderRadius: 'var(--radius-md)',
                background: 'none', border: '1px solid var(--color-border)',
                color: 'var(--color-text-faint)', cursor: 'pointer',
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      ))}
      {showReviewLink && (
        <button
          onClick={() => { void handleReviewInEditor() }}
          style={{
            display: 'block', marginTop: 4, background: 'none', border: 'none',
            cursor: 'pointer', fontSize: 'var(--text-2xs)', fontWeight: 600,
            color: 'var(--color-accent)', padding: '2px 0',
          }}
        >
          Review in pipeline editor →
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// GateControl — approve/reject buttons for a pending human-gate step
// ---------------------------------------------------------------------------

function GateControl({
  runId, stepName, gatePrompt, onResolved
}: {
  runId: string
  stepName: string
  gatePrompt: GatePrompt
  onResolved: () => void
}): React.JSX.Element {
  const [resolving, setResolving] = React.useState(false)
  const isManualTakeover = gatePrompt.kind === 'manual-takeover'
  const question = gatePrompt.prompt ?? (gatePrompt.kind != null ? GATE_QUESTION[gatePrompt.kind] : undefined)

  async function resolve(decision: 'approve' | 'reject' | 'human-resolved'): Promise<void> {
    setResolving(true)
    try {
      if (await window.shopfloor.runs.resolveGate({ runId, stepName, decision })) onResolved()
    } finally {
      setResolving(false)
    }
  }

  return (
    <div
      style={{ padding: '0 16px 12px', borderTop: '1px solid var(--color-border)', paddingTop: 10 }}
      onClick={(e) => e.stopPropagation()}
    >
      {question != null && (
        <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 8 }}>{question}</p>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          data-testid="human-gate-approve"
          disabled={resolving}
          onClick={() => { void resolve('approve') }}
          style={{
            fontSize: 'var(--text-2xs)', fontWeight: 700, padding: '4px 12px', borderRadius: 'var(--radius-md)',
            background: 'var(--color-success)', color: 'var(--color-on-accent)', border: 'none',
            cursor: resolving ? 'wait' : 'pointer', opacity: resolving ? 0.6 : 1,
          }}
        >
          {gatePrompt.approveLabel ?? (isManualTakeover ? 'Let the agent run it' : 'Approve')}
        </button>
        {/* M3-03b: manual-takeover's third resolution — "I did this node's
            work myself" — recorded as human-produced (default: passed) so a
            governanceScope rule has a real human-produced result to check. */}
        {isManualTakeover && (
          <button
            data-testid="manual-takeover-human-resolved"
            disabled={resolving}
            onClick={() => { void resolve('human-resolved') }}
            style={{
              fontSize: 'var(--text-2xs)', fontWeight: 700, padding: '4px 12px', borderRadius: 'var(--radius-md)',
              background: 'var(--color-accent)', color: 'var(--color-on-accent)', border: 'none',
              cursor: resolving ? 'wait' : 'pointer', opacity: resolving ? 0.6 : 1,
            }}
          >
            I did this myself
          </button>
        )}
        <button
          data-testid="human-gate-reject"
          disabled={resolving}
          onClick={() => { void resolve('reject') }}
          style={{
            fontSize: 'var(--text-2xs)', fontWeight: 700, padding: '4px 12px', borderRadius: 'var(--radius-md)',
            background: 'none', border: '1px solid var(--color-error)', color: 'var(--color-error)',
            cursor: resolving ? 'wait' : 'pointer', opacity: resolving ? 0.6 : 1,
          }}
        >
          {gatePrompt.rejectLabel ?? 'Reject'}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// MissionCard (Variant C — Mission Dashboard style)
// ---------------------------------------------------------------------------

function MissionCard({
  card, isRunning, projectPath, projectId, runId, onGateResolved
}: {
  card: CardState
  isRunning: boolean
  onGateResolved: (gate: GatePrompt) => void
  projectPath: string
  projectId: string
  runId: string
}): React.JSX.Element {
  // Any step can pause, not only a 'human-gate' one, so this looks at the gate
  // and not the step type. 'rule-override' is the exception: it needs a written
  // reason, which the pipeline graph's own dialog collects.
  const pendingGatePrompt =
    card.status === 'blocked' && card.gatePrompt?.kind !== 'rule-override'
      ? card.gatePrompt
      : undefined
  const awaitingGate = pendingGatePrompt != null
  const [expanded, setExpanded] = React.useState(false)
  const [showOptimize, setShowOptimize] = React.useState(false)
  const liveRunning = isRunning && card.status === 'running'
  const navigate = useNavigate()

  async function handleOpenInPipeline(): Promise<void> {
    await window.shopfloor.pipeline.load(projectPath)
    navigate(`/projects/${projectId}/pipeline?focusStep=${encodeURIComponent(card.stepName)}`)
  }

  return (
    <div
      style={{
        borderLeft: `4px solid ${STATUS_COLOR[card.status]}`,
        background: liveRunning ? 'color-mix(in srgb, var(--color-running) 8%, transparent)' : 'transparent',
        overflow: 'hidden',
        transition: 'background 0.3s',
      }}
    >
      {/* Main row */}
      <div
        style={{
          display: 'flex', alignItems: 'center', gap: 14, padding: '12px 16px', height: 64,
          cursor: 'pointer',
          boxSizing: 'border-box',
        }}
        onClick={() => { void handleOpenInPipeline() }}
        title="Open in pipeline editor"
      >
        {/* Icon */}
        <div
          style={{
            width: 40, height: 40, borderRadius: 'var(--radius-md)',
            background: `color-mix(in srgb, ${STATUS_COLOR[card.status]} 15%, transparent)`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: STATUS_COLOR[card.status], flexShrink: 0,
          }}
        >
          <StepIcon type={card.stepType} />
        </div>

        {/* Name + tokens */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-text)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              marginBottom: 3,
              textDecoration: card.status === 'blocked' && !awaitingGate ? 'line-through' : 'none',
              opacity: card.status === 'blocked' && !awaitingGate ? 0.5 : 1,
            }}
          >
            {card.stepName}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <StateLabel state={LAMP[card.status]} className="text-2xs">
              {STATUS_LABEL[card.status]}
            </StateLabel>
            {card.inputTokens != null || card.outputTokens != null ? (
              <span
                style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)' }}
              >
                {(card.inputTokens ?? 0).toLocaleString()} in / {(card.outputTokens ?? 0).toLocaleString()} out
              </span>
            ) : (
              <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)', fontFamily: 'var(--font-mono)' }}>
                —
              </span>
            )}
          </div>
        </div>

        {/* Duration + Optimize button */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
          {card.durationMs != null && (
            <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)' }}>{formatMs(card.durationMs)}</span>
          )}
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {(card.log.length > 0 || card.images.length > 0) && (
              <span
                onClick={(e) => { e.stopPropagation(); setExpanded((v) => !v) }}
                style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)', cursor: 'pointer' }}
              >
                {expanded ? '▲' : '▼'} log
              </span>
            )}
            {card.stepType === 'invoke-model' && card.status === 'complete' && (
              <button
                onClick={(e) => { e.stopPropagation(); setShowOptimize((v) => !v) }}
                style={{
                  display: 'flex', alignItems: 'center', gap: 3,
                  fontSize: 'var(--text-2xs)', fontWeight: 700, padding: '2px 7px', borderRadius: 'var(--radius-md)',
                  background: showOptimize ? 'var(--color-accent)' : 'var(--color-node)',
                  color: showOptimize ? 'var(--color-on-accent)' : 'var(--color-accent)',
                  border: 'none', cursor: 'pointer', transition: 'background 0.15s',
                }}
                title="Optimize this step"
              >
                <Zap size={10} />
                Optimize
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Expanded log */}
      {expanded && card.log.length > 0 && (
        <div
          style={{
            padding: '0 16px 12px',
            fontFamily: 'var(--font-mono)', fontSize: 'var(--text-2xs)',
            color: 'var(--color-text-muted)',
            maxHeight: 200, overflowY: 'auto',
            borderTop: '1px solid var(--color-border)',
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          }}
        >
          {card.log.join('')}
        </div>
      )}

      {/* Image artifacts from tool-call results (e.g. a Playwright MCP screenshot) */}
      {expanded && card.images.length > 0 && (
        <div style={{ padding: '0 16px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {card.images.map((img) => (
            <StepOutputImage key={img.filePath} name={img.name} filePath={img.filePath} />
          ))}
        </div>
      )}

      {/* Optimize panel */}
      {showOptimize && (
        <OptimizePanel
          projectPath={projectPath}
          projectId={projectId}
          stepName={card.stepName}
          onClose={() => setShowOptimize(false)}
        />
      )}

      {/* Human-gate approve/reject control */}
      {pendingGatePrompt != null && (
        <GateControl
          runId={runId}
          stepName={card.stepName}
          gatePrompt={pendingGatePrompt}
          onResolved={() => onGateResolved(pendingGatePrompt)}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// HUD Header
// ---------------------------------------------------------------------------

function HUDHeader({
  taskTitle, pipelineName, totalIn, totalOut, stepsComplete, stepsTotal, waveStatus, projectId, runId,
}: {
  taskTitle: string
  pipelineName: string
  totalIn: number
  totalOut: number
  stepsComplete: number
  stepsTotal: number
  waveStatus: WaveStatus
  projectId: string
  runId: string | null
}): React.JSX.Element {
  const navigate = useNavigate()
  const pct = stepsTotal > 0 ? (stepsComplete / stepsTotal) * 100 : 0
  const totalTokens = totalIn + totalOut
  const isActive = waveStatus === 'running'

  return (
    <div
      style={{
        padding: '12px 16px',
        borderBottom: '1px solid var(--color-border)',
        flexShrink: 0,
        backgroundColor: 'var(--color-bg)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 6 }}>
        <div>
          <div style={{ fontSize: 'var(--text-sm)', fontWeight: 700, color: 'var(--color-text)', lineHeight: 1.3 }}>
            {taskTitle}
          </div>
          {pipelineName !== '' && (
            <div data-testid="run-pipeline" className="mt-0.5 text-2xs text-text-muted">
              {pipelineName} pipeline
            </div>
          )}
          {isActive && (
            <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
              Running
            </div>
          )}
          {waveStatus === 'complete' && (
            <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-success)', marginTop: 2 }}>
              Run complete
            </div>
          )}
          {waveStatus === 'unchanged' && (
            <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-warning)', marginTop: 2 }}>
              Finished without changing anything
            </div>
          )}
          {waveStatus === 'stopped' && (
            <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
              Run stopped
            </div>
          )}
          {waveStatus === 'failed' && (
            <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-error)', marginTop: 2 }}>
              Run failed
            </div>
          )}
          {/* M4-09: this run's Code screen — resolves its actual worktree
              (not the main checkout) via the new run-scoped route. Only
              shown once a run actually exists; a task with no run yet has
              nothing to scope a worktree to. */}
          {runId !== null && (
            <button
              type="button"
              onClick={() => navigate(`/projects/${projectId}/runs/${runId}/code`)}
              style={{
                display: 'block', marginTop: 4, background: 'none', border: 'none',
                cursor: 'pointer', fontSize: 'var(--text-2xs)', fontWeight: 600,
                color: 'var(--color-accent)', padding: '2px 0',
              }}
            >
              Open code →
            </button>
          )}
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div
            style={{
              fontSize: 'var(--text-sm)', fontWeight: 700,
              color: totalTokens > 0 ? 'var(--color-accent)' : 'var(--color-text-faint)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            {totalTokens > 0 ? totalTokens.toLocaleString() : '—'}
          </div>
          <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)' }}>tokens</div>
        </div>
      </div>
      {/* Progress bar */}
      <div style={{ height: 3, background: 'var(--color-border)', borderRadius: 999 }}>
        <div
          style={{
            height: '100%', width: `${pct}%`,
            background: waveStatus === 'failed' ? 'var(--color-failed)' : waveStatus === 'complete' ? 'var(--color-done)' : 'var(--color-running)',
            borderRadius: 999, transition: 'width 0.5s',
          }}
        />
      </div>
      <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)', marginTop: 3 }}>
        {stepsComplete} / {stepsTotal} steps complete
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

function EmptyState(): React.JSX.Element {
  return (
    <div
      style={{
        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)',
      }}
    >
      Select a task to see its run
    </div>
  )
}

// ---------------------------------------------------------------------------
// MissionHUD
// ---------------------------------------------------------------------------

export function MissionHUD({ runId, projectPath, projectId, pipelineName = '', noChanges = false, taskTitle = 'Run' }: MissionHUDProps): React.JSX.Element {
  const navigate = useNavigate()
  const [cards, setCards] = React.useState<Map<string, CardState>>(new Map())
  const [waveStatus, setWaveStatus] = React.useState<WaveStatus>('idle')
  const [showSummary, setShowSummary] = React.useState(false)
  const [summaryData, setSummaryData] = React.useState<WaveSummaryData | null>(null)
  const [challengeAvailable, setChallengeAvailable] = React.useState(false)
  const [challengeId, setChallengeId] = React.useState<string | null>(null)
  const [optimizeToast, setOptimizeToast] = React.useState<string | null>(null)
  const isLive = waveStatus === 'running' || waveStatus === 'idle'

  // Listen for new recommendations
  React.useEffect(() => {
    const cleanup = window.shopfloor.recommendations.onReady((data) => {
      if (data.projectId === projectId) {
        setOptimizeToast('New optimization suggestions available')
        setTimeout(() => setOptimizeToast(null), 5000)
      }
    })
    return cleanup
  }, [projectId])

  // Load historical steps on mount (also initializes live run cards if already started)
  React.useEffect(() => {
    if (runId === null) {
      setCards(new Map())
      setWaveStatus('idle')
      return
    }

    let cancelled = false
    void (async () => {
      const [steps, pauses] = await Promise.all([
        window.shopfloor.waves.getSteps(runId, projectPath).catch((): WaveStep[] => []),
        // Gates are announced once, so one that opened before this view was
        // listening (on another page, or at launch) is read back here.
        window.shopfloor.runs.getActivePauses(projectId, projectPath).catch((): RunPause[] => []),
      ])
      if (cancelled) return
      const ownPauses = pauses.filter((pause) => pause.runId === runId)

      // No steps yet means a new run — IPC events will add its cards.
      if (steps.length > 0) {
        setCards(new Map(steps.map((ws) => [ws.stepName, waveStepToCardState(ws)])))
        if (steps.every((s) => s.status === 'complete')) setWaveStatus('complete')
        else if (steps.some((s) => s.status === 'failed')) setWaveStatus('failed')
        else if (steps.some((s) => s.status === 'running')) setWaveStatus('running')
      }
      if (ownPauses.length > 0) {
        setWaveStatus('running')
        setCards((prev) =>
          ownPauses.reduce((cards, pause) => withPendingGate(cards, pause.stepName, pauseToGatePrompt(pause)), prev)
        )
      }
    })()

    return () => { cancelled = true }
  }, [runId, projectId, projectPath])

  // Subscribe to IPC events
  React.useEffect(() => {
    if (runId === null) return
    const ipc = window.electron.ipcRenderer

    const cleanupStarted = ipc.on(IPC_CHANNELS.RUN_STEP_STARTED, (_e: unknown, payload: unknown) => {
      const p = payload as { runId?: string; stepName?: string; stepType?: string }
      if (p.runId !== runId) return
      const stepName = p.stepName ?? '(unknown)'
      setWaveStatus('running')
      setCards((prev) => {
        const next = new Map(prev)
        const existing = next.get(stepName)
        if (existing == null) {
          next.set(stepName, {
            stepName, stepType: p.stepType ?? 'unknown',
            status: 'running', inputTokens: null, outputTokens: null,
            durationMs: null, log: [], images: [], startedAt: Date.now(),
          })
        } else {
          next.set(stepName, { ...existing, status: 'running' })
        }
        return next
      })
    })

    const cleanupGatePending = ipc.on(IPC_CHANNELS.RUN_GATE_PENDING, (_e: unknown, payload: unknown) => {
      const p = payload as {
        runId?: string
        stepName?: string
        prompt?: string
        approveLabel?: string
        rejectLabel?: string
        kind?: string
      }
      if (p.runId !== runId) return
      const gatePrompt = { prompt: p.prompt, approveLabel: p.approveLabel, rejectLabel: p.rejectLabel, kind: p.kind }
      setCards((prev) => withPendingGate(prev, p.stepName ?? '(unknown)', gatePrompt))
    })

    const cleanupMessage = ipc.on(IPC_CHANNELS.RUN_MESSAGE, (_e: unknown, payload: unknown) => {
      const msg = payload as AgentMessage
      if (msg.runId !== runId) return
      setCards((prev) => {
        const next = new Map(prev)
        const card = next.get(msg.stepName)
        if (card != null) {
          next.set(msg.stepName, {
            ...card,
            log: [...card.log, msg.content],
            images: msg.images != null && msg.images.length > 0 ? [...card.images, ...msg.images] : card.images
          })
        }
        return next
      })
    })

    const cleanupCompleted = ipc.on(IPC_CHANNELS.RUN_STEP_COMPLETED, (_e: unknown, payload: unknown) => {
      const p = payload as { runId?: string; stepName?: string; success?: boolean; inputTokens?: number; outputTokens?: number }
      if (p.runId !== runId) return
      const stepName = p.stepName ?? '(unknown)'
      setCards((prev) => {
        const next = new Map(prev)
        const card = next.get(stepName)
        if (card != null) {
          const durationMs = card.startedAt != null ? Date.now() - card.startedAt : null
          next.set(stepName, {
            ...card,
            status: p.success !== false ? 'complete' : 'failed',
            durationMs,
            inputTokens: p.inputTokens ?? card.inputTokens,
            outputTokens: p.outputTokens ?? card.outputTokens,
          })
        }
        return next
      })
    })

    const cleanupRunCompleted = ipc.on(IPC_CHANNELS.RUN_COMPLETED, (_e: unknown, payload: unknown) => {
      const p = payload as { runId?: string; outputError?: { message: string; reason: string } | null; noChanges?: boolean }
      if (p.runId !== runId) return
      setWaveStatus(p.noChanges === true ? 'unchanged' : 'complete')
      // The summary celebrates finished work, and there is none.
      if (p.noChanges === true) return

      if (p.outputError?.reason === 'save_failed') {
        toast.error("Could not save this run's work to a branch", { description: p.outputError.message })
      } else if (p.outputError != null) {
        toast.error('Could not create the pull request', {
          description: p.outputError.message,
          action: { label: 'Open Settings', onClick: () => navigate('/settings') }
        })
      }
      // Fetch summary and check for challenge
      Promise.all([
        window.shopfloor.waves.getSummary(runId, projectPath, projectId, pipelineName),
        window.shopfloor.mastery.getChallenge(runId),
      ]).then(([summary, challenge]) => {
        setSummaryData(summary)
        if (challenge != null) {
          setChallengeAvailable(true)
          setChallengeId(challenge.id)
        }
        setShowSummary(true)
      }).catch(() => { /* summary is best-effort */ })
    })

    const cleanupRunFailed = ipc.on(IPC_CHANNELS.RUN_FAILED, (_e: unknown, payload: unknown) => {
      const p = payload as { runId?: string; stopped?: boolean }
      if (p.runId !== runId) return
      setWaveStatus(p.stopped === true ? 'stopped' : 'failed')
      // Mark any queued/running cards as blocked
      setCards((prev) => {
        const next = new Map(prev)
        for (const [key, card] of next) {
          if (card.status === 'queued' || card.status === 'running' || card.gatePrompt != null) {
            next.set(key, { ...card, status: card.status === 'failed' ? 'failed' : 'blocked', gatePrompt: undefined })
          }
        }
        return next
      })
    })

    return () => {
      if (typeof cleanupStarted === 'function') cleanupStarted()
      if (typeof cleanupGatePending === 'function') cleanupGatePending()
      if (typeof cleanupMessage === 'function') cleanupMessage()
      if (typeof cleanupCompleted === 'function') cleanupCompleted()
      if (typeof cleanupRunCompleted === 'function') cleanupRunCompleted()
      if (typeof cleanupRunFailed === 'function') cleanupRunFailed()
    }
  }, [runId, navigate, pipelineName, projectId, projectPath])

  if (runId === null) return <EmptyState />

  const cardList = Array.from(cards.values())
  const stepsComplete = cardList.filter((c) => c.status === 'complete').length
  const totalIn = cardList.reduce((s, c) => s + (c.inputTokens ?? 0), 0)
  const totalOut = cardList.reduce((s, c) => s + (c.outputTokens ?? 0), 0)

  return (
    <div
      style={{
        display: 'flex', flexDirection: 'column', height: '100%',
        backgroundColor: 'var(--color-bg)',
        position: 'relative',
      }}
    >
      {/* Optimize toast */}
      {optimizeToast != null && (
        <div
          style={{
            position: 'absolute', bottom: 16, right: 16, zIndex: 100,
            background: 'var(--color-accent)', color: 'var(--color-on-accent)',
            padding: '8px 14px', borderRadius: 'var(--radius-md)', fontSize: 'var(--text-xs)', fontWeight: 700,
            boxShadow: 'var(--shadow-md)',
            cursor: 'pointer',
          }}
          onClick={() => setOptimizeToast(null)}
        >
          {optimizeToast}
        </div>
      )}
      {showSummary && summaryData != null && (
        <WaveSummary
          summary={summaryData}
          waveResult={waveStatus === 'failed' ? 'failed' : 'success'}
          taskTitle={taskTitle}
          challengeAvailable={challengeAvailable}
          onContinueToChallenge={() => {
            setShowSummary(false)
            if (challengeId != null) {
              window.location.hash = `#/mastery/challenge/${challengeId}`
            }
          }}
          onSkip={() => setShowSummary(false)}
        />
      )}
      <HUDHeader
        taskTitle={taskTitle}
        pipelineName={pipelineName}
        totalIn={totalIn}
        totalOut={totalOut}
        stepsComplete={stepsComplete}
        stepsTotal={cardList.length}
        waveStatus={waveStatus === 'complete' && noChanges ? 'unchanged' : waveStatus}
        projectId={projectId}
        runId={runId}
      />
      <div
        style={{
          flex: 1, padding: '8px 16px', display: 'flex', flexDirection: 'column',
          gap: 8, overflowY: 'auto',
        }}
      >
        {cardList.length === 0 && waveStatus === 'running' && (
          <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--color-text-faint)', fontSize: 'var(--text-xs)' }}>
            Starting the run…
          </div>
        )}
        {cardList.map((card) => (
          <MissionCard
            key={card.stepName}
            card={card}
            isRunning={isLive}
            projectPath={projectPath}
            projectId={projectId}
            runId={runId}
            onGateResolved={(gate) => {
              setCards((prev) => {
                const current = prev.get(card.stepName)
                // Events may already have moved the step on, or opened its next gate.
                if (current?.gatePrompt !== gate || current.status !== 'blocked') return prev
                return new Map(prev).set(card.stepName, withoutGate(current))
              })
            }}
          />
        ))}
        <RuleOverridesPanel projectPath={projectPath} runId={runId} />
      </div>
    </div>
  )
}

import { createInterface } from 'readline'
import { PassThrough } from 'stream'
import { readFile, mkdir } from 'fs/promises'
import { readFileSync } from 'fs'
import { basename, dirname, join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import { sendToWindow } from '../send-to-window'
import type {
  ShopfloorConfig,
  Pipeline,
  PipelineStep,
  InvokeModelStep,
  RunShellStep,
  RunTestsStep,
  HumanGateStep,
  IfGradeBelowStep,
  CustomStep,
  HandoffStep,
  PerItemStep,
  PlannerOutput,
  PlannerTask,
  GraphNode,
  Edge,
  PortItem,
  Rule,
  RuleTier
} from '../../shared/pipeline-types'
import {
  ensureGraph,
  evaluateCondition,
  isRecordedFailure,
  decodePlannerOutput,
  validatePlannerOutput,
  type RecordedResult
} from '../../shared/pipeline-graph'
import { IPC_CHANNELS, type AgentMessage, type StopGateKind } from '../../shared/ipc-types'
import type { RunContext as ProviderRunContext } from '../../shared/provider-types'
import { createWorktree } from '../worktree/manager'
import { killTree, killTreeOnAbort, spawnTree } from '../process-tree'
import { describeLibraryItems, findStepLibraryItems, withLibraryItems } from '../library/step-library'
import { describeRule } from '@shared/pipeline-rules'
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import { hasChanges, hasCommitHooks, saveUnfinishedWork, writeBranchOutput } from '../output/branch-output'
import { findNestedWork } from '../output/nested-repos'
import { GithubOutputError } from '../integrations/github'
import {
  recordToolUse,
  saveStepItems,
  saveStepResult,
  startWaveStep,
  completeWaveStep,
  interruptWaveStep,
  recordPersonStep,
  blockWaveStep,
  getRecentWaveStepsForProject,
  getWaveSteps
} from '../game/wave-service'
import { recordGradeBranchRoute } from '../game/rework-signals'
import { getRecommendations, insertRecommendationIfNew } from '../game/recommendation-engine'
import { buildTranscript, gradeRun, saveGradeResults } from '../game/grading-engine'
import { recordMergeAttributionSuggestions } from '../game/held-after-merge'
import { checkTechDebt } from '../tech-debt/tech-debt'
import { getTaskImages } from '../tasks/task-images'
import { getRunMessages, insertMessage } from './run-messages'
import {
  recordRunCompleted,
  recordAutoGrade,
  shouldAutoTrigger,
  dispatchTriggerActions
} from '../game/trigger-orchestrator'
import { runToolLoop, type McpTool } from '../mcp/tool-loop'
import { SHOPFLOOR_SERVER, TERMINAL_SERVER } from '../../shared/tool-servers'
import { readImprovedSkills } from '../game/improved-skills'
import { startToolServers } from '../mcp/tool-server'
import { createTerminalExecTool } from '../mcp/terminal-tool'
import { getDatabase } from '../db/database'
import { ensureProjectRow } from '../db/project-row'
import { parseShopfloorYaml } from '../yaml/parser'
import { canBeText, itemName, itemProblem, type TaskItem } from '../../shared/item-types'
import {
  agentItemTypes,
  correctionInstruction,
  itemsInstruction,
  itemsQuestion,
  MAX_CORRECTIONS,
  newItemsFile,
  readAgentItems
} from './agent-items'
import { attachmentsOf, attachToTask, taskAsItem } from '../tasks/task-items'
import { tickDone } from '../tasks/task-status'
import { findToolAction, toolCall, type ToolResult } from '../../shared/tools'
import { agentTools } from '../tools/agent-tools'
import { blockedInWords, runCommandTool } from '../tools/run-command'
import { openAgentBridge } from '../tools/agent-bridge'
import { commandInSpace } from '../run-space/use'
import { howItEnded } from '../../shared/run-space'
import { withShopfloorCommand } from '../tools/shopfloor-command'
import { appVault } from '../vault/app-vault'
import { lookAtRefs, removeFromFiles, secretsForStep, thisMoment, type AskPerson, type StepSecrets } from '../vault/step-secrets'
import { SECRET_FINDINGS_ENV, secretProblems, secretsOf } from '../../shared/vault'
import { recordRuleOverride } from './rule-override-service'
import {
  allItems,
  createItemFiles,
  describeInputs,
  itemsOnPort,
  passOn,
  portForItem,
  refuseTextForOtherTypes,
  type StepInputs,
  type StepOutput
} from './step-items'
import {
  getRunLimit,
  countActiveRunsForProject,
  getOldestQueuedRunForProject,
  isRunNonTerminal,
  recordFileTouch,
  getFileTouchesByPath,
  runExclusiveForFile,
  recordPauseStart,
  recordPauseResolved,
  failQueuedRun,
  type StoredLaunchParams
} from './run-concurrency-service'

// Providers that loop on tool calls themselves, so an
// attached step's tools are wired into their native mechanism rather than
// the generic runToolLoop (see executeStep's invoke-model branch).
const NATIVE_TOOL_CALLING_PROVIDERS = new Set(['anthropic', 'codex', 'grok', 'ollama'])
/** These start a project's own tool servers themselves. */
const PROVIDERS_THAT_START_SERVERS = new Set(['anthropic', 'codex', 'grok'])
/** Of those, the ones that also take tools that run in this process. */
const PROVIDERS_WITH_OWN_TOOLS = new Set(['anthropic'])
/** These can hold a model to a format, so that it can't return items of another shape. */
const PROVIDERS_WITH_FORMATS = new Set(['ollama'])

// ---------------------------------------------------------------------------
// Stop gates — the one pause/resume primitive every stop point in a run goes
// through (M1-07). `human-gate` (Phase A) was the original/only one; M1-07
// generalizes it rather than giving judgment-call/budget/stuck-retry/manual-
// takeover/handoff-stop each their own mechanism. `pendingGates` and
// `gateKey`/`resolveGate` are that one shared primitive — every pause below
// (`pauseForStopGate`) registers into the same map and every resume
// (`resolveGate`, called from the `run:resolve-gate` IPC handler) resolves
// through the same function, verifiable by code inspection (M1-07 AC).
// ---------------------------------------------------------------------------

// M3-03b: 'human-resolved' is a third 'manual-takeover'-only resolution,
// alongside the pre-existing approve/reject(+redirect) — "I did this node's
// work myself" rather than "let the agent run" or "skip it". Every other
// gate kind only ever resolves 'approve'/'reject'; nothing here prevents a
// caller from passing 'human-resolved' to a non-manual-takeover gate, but
// the only branch that reads it (runGraph's pre-run manual-takeover check)
// never sees it for any other gate kind.
type GateDecision = 'approve' | 'reject' | 'human-resolved'

export interface GateResolutionExtra {
  /** Required, non-empty, to resolve a pending 'rule-override' gate with 'approve'. */
  reason?: string
  /** 'manual-takeover' gates only: forces the node to forward via this edge once resolved. */
  redirectEdgeId?: string
  /**
   * 'manual-takeover' gates resolved 'human-resolved' only: whether the
   * developer's own work on this node should be recorded as passing the
   * node's check. Defaults to true (passed) when omitted — the simplest
   * input for the common "I did it, it's done" case; a developer whose own
   * work didn't actually pass can still explicitly say so.
   */
  humanResolvedPassed?: boolean
}

const pendingGates = new Map<string, (decision: GateDecision, extra: GateResolutionExtra) => void>()

// M1-06 enforcement: info about a pending 'rule-override' gate, keyed the
// same way as `pendingGates`, so `resolveGate` can validate the bypass
// server-side (reason required, 'locked' never bypassable) before honoring
// it — the one place this is enforced, not duplicated in every IPC handler
// that happens to call it.
interface PendingRuleOverride {
  db: Database.Database
  runId: string
  nodeId: string
  ruleId: string
  tier: RuleTier
}

const pendingRuleOverrides = new Map<string, PendingRuleOverride>()

// M1-07 manual takeover: a person asks to do a step themselves — any step, not
// only one a rule marked as a gate. Keyed by `gateKey`, with the step's name or
// its node's id.
const manualTakeoverRequests = new Set<string>()

/** The steps running right now, by `gateKey` with the step's name. Aborting one interrupts only that step. */
const runningSteps = new Map<string, AbortController>()

/**
 * Called from the `run:manual-takeover` IPC handler. A step that is running is
 * interrupted and then waits for the person. One that hasn't started waits when
 * its turn comes.
 */
export function requestManualTakeover(runId: string, step: string): void {
  const running = runningSteps.get(gateKey(runId, step))
  if (running != null) running.abort(new Error('A person took over this step'))
  else manualTakeoverRequests.add(gateKey(runId, step))
}

function consumeManualTakeoverRequest(runId: string, node: GraphNode): boolean {
  const byName = manualTakeoverRequests.delete(gateKey(runId, node.step.name))
  return manualTakeoverRequests.delete(gateKey(runId, node.id)) || byName
}

/** The rule a paused step waits to have overridden, if any. */
export function getPendingRuleOverride(runId: string, stepName: string): PendingRuleOverride | undefined {
  return pendingRuleOverrides.get(gateKey(runId, stepName))
}

/**
 * M3-02: before a step writes to `filePath`, check whether any *other*,
 * still-non-terminal run has already touched it; if so, pause via the same
 * stop-gate mechanism as every other pause point ('file-overlap') instead of
 * proceeding. The check-and-record is wrapped in `runExclusiveForFile` (see
 * that function's own comment in run-concurrency-service.ts) so two runs
 * checking the same path at the same moment can never both see "no overlap"
 * and both proceed — only one of them records the touch and moves on; the
 * other sees the just-recorded touch and pauses instead. The touch is
 * recorded only once the check has actually passed (no pending pause, or a
 * pause that resolved with 'approve') — never speculatively before that,
 * so a rejected/still-pending pause never falsely claims the file.
 */
async function guardFileOverlap(ctx: PipelineContext, stepName: string, filePath: string): Promise<void> {
  const overlapsWithOtherRun = await runExclusiveForFile(filePath, async () => {
    const touches = getFileTouchesByPath(ctx.db, filePath)
    const overlapping = touches.some((t) => t.runId !== ctx.runId && isRunNonTerminal(ctx.db, t.runId))
    if (!overlapping) {
      recordFileTouch(ctx.db, ctx.runId, filePath)
    }
    return overlapping
  })

  if (!overlapsWithOtherRun) return

  const { decision } = await pauseForStopGate(ctx, stepName, 'file-overlap', { filePath })
  if (decision === 'reject') {
    throw new Error(`Step "${stepName}" paused on file overlap for "${filePath}" and was rejected`)
  }
  // Approved past the overlap — only now does this run claim the file; the
  // other run's own touch (whatever it was) is left exactly as recorded.
  await runExclusiveForFile(filePath, async () => {
    recordFileTouch(ctx.db, ctx.runId, filePath)
  })
}

function inferImageMediaType(filename: string): string {
  const ext = filename.slice(filename.lastIndexOf('.') + 1).toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    default:
      return 'image/png'
  }
}

function gateKey(runId: string, stepName: string): string {
  return `${runId}:${stepName}`
}

/**
 * Called from the `run:resolve-gate` IPC handler when the developer approves
 * or rejects a pending stop gate — human-gate, judgment-call, rule-override,
 * budget-exceeded, stuck-retry, risky-action, manual-takeover, handoff-stop:
 * every one of them resolves through this one function. Returns false if no
 * gate is currently pending for that run/step (e.g. a stale/duplicate call,
 * or — for 'rule-override' — a bypass this function itself refused).
 *
 * M1-06 enforcement lives here, not scattered across callers: a pending
 * 'rule-override' gate can only resolve with 'approve' when its rule's tier
 * isn't 'locked' and `extra.reason` is non-empty; only then is the override
 * actually recorded (via Phase B's `recordRuleOverride`), and only then does
 * the run proceed past that rule.
 */
export function resolveGate(
  runId: string,
  stepName: string,
  decision: GateDecision,
  extra: GateResolutionExtra = {}
): boolean {
  const key = gateKey(runId, stepName)
  const resolve = pendingGates.get(key)
  if (resolve == null) return false

  const overrideInfo = pendingRuleOverrides.get(key)
  if (overrideInfo != null && decision === 'approve') {
    if (overrideInfo.tier === 'locked') return false
    if (extra.reason == null || extra.reason.trim() === '') return false
    recordRuleOverride(overrideInfo.db, {
      runId: overrideInfo.runId,
      nodeId: overrideInfo.nodeId,
      ruleId: overrideInfo.ruleId,
      reason: extra.reason
    })
  }

  pendingGates.delete(key)
  pendingRuleOverrides.delete(key)
  resolve(decision, extra)
  return true
}

/**
 * The one pause primitive (M1-07). Sends `RUN_GATE_PENDING` (now carrying a
 * `kind` so the UI can render the right prompt for whichever stop reason this
 * is) and returns a Promise that only `resolveGate` above can settle.
 *
 * M3-07b: also persists the pause (`recordPauseStart`) so it survives an app
 * restart — the in-memory `RUN_GATE_PENDING` event above is additive, still
 * what `GraphCanvas.tsx` uses live while a run's graph view is open, but
 * nothing live is listening for it once the window reloads/restarts. The
 * resolver registered in `pendingGates` is the *only* function that ever
 * settles this promise (via `resolveGate`, whichever decision it carries —
 * approve/reject/human-resolved), so marking the pause resolved right inside
 * that resolver (together with the decision itself, which `getHadRework`
 * reads), before it calls `resolve`, is the one place that covers every
 * resolution path (the `run:resolve-gate` IPC handler, and every
 * internal `resolveGate` caller) without needing to duplicate this call at
 * each of them.
 */
async function pauseForStopGate(
  ctx: PipelineContext,
  stepName: string,
  kind: StopGateKind,
  extraPayload: Record<string, unknown> = {}
): Promise<{ decision: GateDecision } & GateResolutionExtra> {
  const { db, win, runId } = ctx
  sendToWindow(win, IPC_CHANNELS.RUN_GATE_PENDING, { runId, stepName, kind, ...extraPayload })
  recordPauseStart(db, runId, stepName, kind, extraPayload)
  const { signal } = ctx
  return new Promise((resolve, reject) => {
    const key = gateKey(runId, stepName)
    const stop = (): void => {
      pendingGates.delete(key)
      pendingRuleOverrides.delete(key)
      recordPauseResolved(db, runId, stepName)
      reject(signal?.reason)
    }
    pendingGates.set(key, (decision, extra) => {
      signal?.removeEventListener('abort', stop)
      recordPauseResolved(db, runId, stepName, decision)
      resolve({ decision, ...extra })
    })
    if (signal?.aborted === true) stop()
    else signal?.addEventListener('abort', stop, { once: true })
  })
}

/** Total input+output tokens recorded for a run so far — the per-run figure
 *  the wave-telemetry system (Milestone 4 prior work) already tracks, reused
 *  here as the concrete meaning of a node's `budgetLimitTokens` (M1-07). */
function sumRunTokens(db: Database.Database, runId: string): number {
  return getWaveSteps(db, runId).reduce((acc, s) => acc + (s.inputTokens ?? 0) + (s.outputTokens ?? 0), 0)
}

/**
 * M1-06: a 'recommended' rule's failure must never block forward progress —
 * only surface a warning. Reuses the trigger-orchestrator's `notify_user`
 * infrastructure (the `notifications` table + `IMPROVEMENT_NOTIFICATION_CREATED`
 * event) rather than inventing a second warning channel.
 */
function emitRuleWarning(ctx: PipelineContext, node: GraphNode, message: string): void {
  const id = crypto.randomUUID()
  const now = Date.now()
  const dimension = `rule:${node.name}`
  ctx.db
    .prepare(
      `INSERT INTO notifications (id, project_id, run_id, dimension, grade, suggested_action, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, ctx.projectId, ctx.runId, dimension, 'recommended', message, now)
  sendToWindow(ctx.win, IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, {
    id,
    runId: ctx.runId,
    dimension,
    grade: 'recommended',
    suggestedAction: message,
    createdAt: now
  })
}

// ---------------------------------------------------------------------------
// MCP tool registry for invoke-model steps' `mcp_servers` field.
//
// This registry holds the tools that are built into Shopfloor. The servers a
// project adds itself are started for each step, see mcp/tool-server.ts.
//
// Each registered tool records which server it belongs to (`serverName`), so
// a step's own declared `mcp_servers` names can be used to filter the
// registry down to just the tools that step actually attached — see
// `toolsForStep` below. Without this, any step with a non-empty `mcp_servers`
// got the entire global registry, regardless of which server names it named.
// ---------------------------------------------------------------------------

const mcpTools = new Map<string, { serverName: string; tool: McpTool }>()

export function registerMcpTool(serverName: string, tool: McpTool): void {
  mcpTools.set(tool.name, { serverName, tool })
}

export function clearMcpTools(): void {
  mcpTools.clear()
}

// Tools belonging to one of `serverNames`, keyed by tool name, so a step can
// only see and call tools whose owning server it declared in its own
// `mcp_servers` array.
function toolsForServers(serverNames: readonly string[]): Map<string, McpTool> {
  const filtered = new Map<string, McpTool>()
  for (const { serverName, tool } of mcpTools.values()) {
    if (serverNames.includes(serverName)) filtered.set(tool.name, tool)
  }
  return filtered
}

// M4-03: ambient worktree binding — every tool a step attaches runs with this step's own `worktreePath` merged into
// its call args as `cwd`, overriding anything the model itself supplied for
// that key. Only `terminal_exec` reads `cwd` today, but binding it here once
// for every tool (rather than special-casing just the terminal tool) means
// any future cwd-sensitive tool gets step-scoping for free, and the model
// can never aim a tool outside the step's own worktree by passing its own
// `cwd` argument.
function bindTools(tools: Map<string, McpTool>, worktreePath: string, signal?: AbortSignal): Map<string, McpTool> {
  const bound = new Map<string, McpTool>()
  for (const [name, tool] of tools) {
    bound.set(name, {
      ...tool,
      call: (args) => tool.call({ ...args, cwd: worktreePath }, signal)
    })
  }
  return bound
}

// M4-03: the terminal tool is the first real (non-test) entry in the MCP
// tool registry — registered once at module load, same self-registration
// idiom `providers/registry.ts` already uses for providers, rather than a
// bespoke app-startup wiring step. A project opts a step into it by
// declaring 'shopfloor-terminal' in that step's own `mcp_servers` array,
// exactly like any other M4-02-gated tool/server pair.
registerMcpTool(TERMINAL_SERVER, createTerminalExecTool())

// ---------------------------------------------------------------------------
// Custom step — declared `outputs`, captured from a per-run scratch file and
// kept available for later steps in the pipeline to reference. Extends the
// same "return value from executeStep()" idea invoke-model uses for tokens,
// via an adjacent per-step-output store rather than a second step-result
// channel threaded through executeStep()'s return type.
// ---------------------------------------------------------------------------

const stepOutputs = new Map<string, Record<string, unknown>>()

export function getStepOutput(runId: string, stepName: string): Record<string, unknown> | undefined {
  return stepOutputs.get(`${runId}:${stepName}`)
}

// ---------------------------------------------------------------------------
// Planner structured output (M2-09) — same "per-run adjacent store keyed by
// run id + step name" idiom as `stepOutputs` just above, kept as its own
// typed map rather than widening `stepOutputs`' `Record<string, unknown>`
// shape to smuggle a `PlannerOutput` through it dishonestly.
// ---------------------------------------------------------------------------

const plannerOutputs = new Map<string, PlannerOutput>()

/** Read by a `per-item` node's `plannerStepName` reference (see executeStep). */
export function getPlannerOutput(runId: string, stepName: string): PlannerOutput | undefined {
  return plannerOutputs.get(`${runId}:${stepName}`)
}

/**
 * M2-09: parses an `invoke-model` planner step's raw accumulated text as its
 * structured `PlannerOutput` — the same "ask for bare JSON, strip markdown
 * fences, `JSON.parse`, decode defensively" convention
 * `pipeline-generator.ts`'s `generatePipelineFromDescription` already
 * established for a structured-JSON-response provider call, reused here
 * rather than reinvented. On success the validated output is stashed so a
 * downstream `per-item` node can read it by this step's name. Returns
 * whether the output actually validated — this becomes the node's own
 * recorded "check" result (see `runNode`), read by whatever rule (if any)
 * is attached to this planner node exactly like every other check-sourced
 * rule condition already in the graph model. Never throws; a parse/shape
 * failure is reported as `false`, never guessed at from the raw text.
 */
function tryStorePlannerOutput(runId: string, stepName: string, raw: string): boolean {
  // A loop can run the planner again; its earlier plan must not outlive that.
  plannerOutputs.delete(`${runId}:${stepName}`)
  try {
    const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim()
    const parsed: unknown = JSON.parse(cleaned)
    const output = decodePlannerOutput(parsed)
    if (validatePlannerOutput(output).length > 0) return false
    plannerOutputs.set(`${runId}:${stepName}`, output)
    return true
  } catch {
    return false
  }
}

/**
 * M2-09: builds one dispatch promise per planner task, memoized by task name
 * so a diamond dependency (two tasks sharing a common dependency) only runs
 * that shared dependency once, and ordered so a task's own dispatch
 * (`runOne`) never starts until every task it `dependsOn` has resolved.
 * Assumes an acyclic `tasks` list — `validatePlannerOutput` is the only
 * caller-side guarantee of that, enforced before this function ever sees
 * the list (see `tryStorePlannerOutput`).
 */
function dispatchPlannerOrderedRuns<T>(
  tasks: PlannerTask[],
  runOne: (task: PlannerTask) => Promise<T>
): Promise<T>[] {
  const byName = new Map(tasks.map((t) => [t.name, t]))
  const started = new Map<string, Promise<T>>()

  function runFor(task: PlannerTask): Promise<T> {
    const existing = started.get(task.name)
    if (existing != null) return existing
    const promise = Promise.all(
      task.dependsOn.map((depName): Promise<unknown> => {
        const dep = byName.get(depName)
        return dep != null ? runFor(dep) : Promise.resolve(undefined)
      })
    ).then(() => runOne(task))
    started.set(task.name, promise)
    return promise
  }

  return tasks.map((t) => runFor(t))
}

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export interface PipelineContext {
  db: Database.Database
  globalDb: Database.Database
  win: BrowserWindow
  projectId: string
  projectPath: string
  taskId: string
  runId: string
  config: ShopfloorConfig
  pipelineName: string
  // M1-08: which entry point this run was started from, if named explicitly
  // (e.g. a handoff's `targetEntryPointId`). When omitted, `runGraph` falls
  // back to its original seeding (every node with no inbound edges) —
  // unchanged behavior for every existing caller.
  entryPointId?: string
  // Items the run starts with, given to its first node(s): what a handoff
  // passed on.
  inputItems?: PortItem[]
  /** See `StoredLaunchParams`. */
  startChain?: string[]
  uncommitted?: boolean
  /** Set by the run itself, once a step's commands ran in the Isolated run space. */
  spaceUse?: { used: boolean }
  // M5-07: execution-time-only model override for this one run — applied to
  // every `invoke-model` step (including ones reached via `if-grade-below`
  // branch sub-pipelines and `per-item` sub-pipelines, since those recurse
  // through `runGraph`/`executeStep` with this same `ctx`). Never persisted:
  // the pipeline's own stored `model` fields in `ctx.config` are read-only
  // from this run's point of view — see `executeStep`'s 'invoke-model'
  // branch, which shallow-copies the step rather than mutating it in place.
  // Omitted (undefined) for every existing caller, so default behavior
  // (each step's own authored `model`) is unchanged.
  modelOverride?: string
  // M5-09 (changes-requested fix): marks this run as a throwaway evaluation
  // run (`evaluation-service.ts`'s `runEvaluation`), threaded the same way
  // `modelOverride` is — an explicit boolean on the context rather than
  // re-deriving it from the task row's `is_evaluation` column at every call
  // site. Deliberately separate from (and not to be conflated with)
  // `tasks.is_evaluation`, which only governs Hub/Board visibility of the
  // synthetic task row. `executePipeline` reads this flag to gate
  // every *external-world*, persistent post-run side effect that isn't the
  // run's own transcript/metrics (branch/PR push, recommendations, the
  // automatic trigger orchestrator) — an evaluation run must never push a
  // real branch/PR or rewrite a real skill file, purely for a disposable
  // quality/cost comparison. Grading and usage/metrics capture (what the
  // comparison view actually needs) are untouched by this flag. Omitted
  // (undefined/false) for every existing caller, so default behavior for
  // every non-evaluation run is unchanged.
  isEvaluation?: boolean
  /** Aborted when the person stops the run. Set by `executePipeline`. */
  signal?: AbortSignal
  /** Tells the runs of a per-item step apart, e.g. "review 2/". Set by `executePipeline`. */
  itemPath?: string
  /** The run's own task, for its first steps. Set by `executePipeline`. */
  taskItem?: PortItem
  /** The work of per-item steps that is still going. Set by `executePipeline`. */
  itemRuns?: Set<ItemRun>
}

interface ItemRun {
  /** The per-item step, and which of its items this is. */
  stepName: string
  item: string
  /** Settles when the work ends, however it ends. Never rejects. */
  ended: Promise<void>
}

function trackItemRun(ctx: PipelineContext, stepName: string, item: string, work: Promise<unknown>): void {
  const entry: ItemRun = {
    stepName,
    item,
    ended: work.then(
      () => undefined,
      () => undefined
    )
  }
  ctx.itemRuns?.add(entry)
  void entry.ended.then(() => ctx.itemRuns?.delete(entry))
}

/** The same step for the same item has the same key on every try, so what it made is replaced, not added. */
function stepKey(ctx: PipelineContext, node: GraphNode): string {
  return `${ctx.runId}/${ctx.itemPath ?? ''}${node.name}`
}

/** A short name for an item in a message: a name it has, or else its place in the list. */
function nameOfItem(value: unknown, index: number): string {
  const named = value != null && typeof value === 'object' ? value : {}
  const name = typeof value === 'string' ? value : 'name' in named ? named.name : 'title' in named ? named.title : null
  const line = typeof name === 'string' ? name.trim().split('\n')[0] : ''
  return line === '' ? `item ${index + 1}` : line.length > 60 ? `${line.slice(0, 60)}…` : line
}

/**
 * Steps that don't wait for their items can leave some going when the last step
 * ends. They work in the run's folder, so the run isn't over before they are.
 */
async function waitForItemRuns(ctx: PipelineContext, itemRuns: Set<ItemRun>): Promise<void> {
  const byStep = new Map<string, string[]>()
  for (const { stepName, item } of itemRuns) byStep.set(stepName, [...(byStep.get(stepName) ?? []), item])
  for (const [stepName, items] of byStep) {
    const text = `Every other step is done. "${stepName}" is still working on: ${items.join(', ')}`
    sendToWindow(
      ctx.win,
      IPC_CHANNELS.RUN_MESSAGE,
      insertMessage(ctx.db, ctx.projectPath, ctx.runId, stepName, 'system', 'info', text)
    )
  }
  // An item can start more of them itself.
  while (itemRuns.size > 0) await Promise.all([...itemRuns].map((run) => run.ended))
}

/** How long stopped work gets to end before what it made so far is saved. */
const STOP_GRACE_MS = 10_000

// Backward-compatible alias kept for any existing callers
export type RunContext = PipelineContext

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Step executor
// ---------------------------------------------------------------------------

/** Keeps what a command prints, so it can be passed on. `log` also has its errors. */
interface CommandOutput {
  stdout: string
  log: string
  /** Null until it ends, and when it was ended before it could exit. */
  exitCode: number | null
}

/** What a command prints, without the secrets it was given. */
function withoutSecrets(stream: NodeJS.ReadableStream | null, secrets: StepSecrets | null): NodeJS.ReadableStream | null {
  if (stream == null || secrets == null) return stream
  const pieces = secrets.mask.inPieces()
  const masked = new PassThrough({ encoding: 'utf8' })
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => masked.write(pieces.add(chunk)))
  stream.on('end', () => masked.end(pieces.end()))
  return masked
}

function captureOutput(stdout: NodeJS.ReadableStream | null, stderr: NodeJS.ReadableStream | null, output: CommandOutput): void {
  stdout?.setEncoding('utf8')
  stdout?.on('data', (chunk: string) => {
    output.stdout += chunk
    output.log += chunk
  })
  stderr?.setEncoding('utf8')
  stderr?.on('data', (chunk: string) => {
    output.log += chunk
  })
}

/** A failed command, with what it returned or printed for whatever handles the failure. */
class CommandFailure extends Error {
  constructor(
    cause: Error,
    readonly output: StepOutput,
    readonly exitCode: number | null
  ) {
    super(cause.message, { cause })
  }
}

/**
 * Runs a step's command with its items available as files (see
 * `createItemFiles`), and returns the items it wrote, or what it printed if
 * it wrote none. A command that fails can still return items: a check that
 * finds problems exits with an error and reports what it found.
 */
async function runCommandWithItems(
  ctx: PipelineContext,
  node: GraphNode,
  inputs: StepInputs,
  onItemsError: (message: string) => void,
  onResult: (result: ToolResult) => void,
  run: (itemEnv: Record<string, string>, output: CommandOutput) => Promise<void>,
  itemsFolder?: string,
  secrets?: { given: StepSecrets; cwd: string } | null
): Promise<{ output: StepOutput; exitCode: number | null }> {
  const files = await createItemFiles(node, inputs, {
    task: taskAsItem(ctx.db, ctx.taskId),
    runId: ctx.runId,
    pipelineName: ctx.pipelineName,
    stepKey: stepKey(ctx, node)
  }, itemsFolder)
  const output: CommandOutput = { stdout: '', log: '', exitCode: null }
  let result: ToolResult | undefined
  const clean = <T>(value: T): T => (secrets == null ? value : secrets.given.mask.all(value))
  const began = secrets != null ? await thisMoment(secrets.cwd) : null
  try {
    try {
      try {
        try {
          await run(files.env, output)
        } finally {
          // Before anything else can read them, also when the command failed
          const written = secrets != null && began != null ? await removeFromFiles(secrets.cwd, began, secrets.given.mask, dirname(files.env['SHOPFLOOR_INPUT_ITEMS_PATH'])) : []
          if (written.length > 0) throw new Error(`"${node.name}" wrote a secret to ${written.join(', ')}. Shopfloor took it out again. A secret must not be in the files of a project.`)
        }
      } finally {
        result = clean(await files.readResult())
        if (result != null) onResult(result)
      }
    } catch (err) {
      // What a tool found says more than its exit code
      const found = result?.passed === false && output.exitCode === 1 ? new Error(`${node.name}: ${result.summary}`) : err
      const error = found instanceof Error ? found : new Error(String(found))
      // The command's own failure matters more than a file it left half done.
      const ports = clean(await files.read().catch(() => undefined))
      const text = `${error.message}\n${output.log}`.trim()
      throw new CommandFailure(
        error,
        ports != null ? { kind: 'ports', ports, failure: text } : { kind: 'text', text, failed: true },
        output.exitCode
      )
    }
    const text: StepOutput = { kind: 'text', text: output.stdout.trim() || output.log.trim() }
    try {
      const ports = clean(await files.read())
      return { output: ports != null ? { kind: 'ports', ports } : text, exitCode: output.exitCode }
    } catch (err) {
      if ((node.step as { continue_on_error?: boolean }).continue_on_error !== true) throw err
      onItemsError(clean((err as Error).message))
      return { output: text, exitCode: output.exitCode }
    }
  } finally {
    await files.remove()
  }
}

/**
 * Runs one shell command to its end, showing its output line by line. Rejects
 * when it exits with an error (unless the step continues on errors), times out,
 * or is stopped with the run.
 */
function runCommand(
  ctx: PipelineContext,
  step: CustomStep | RunShellStep | RunTestsStep,
  command: string,
  options: {
    cwd: string
    env: NodeJS.ProcessEnv
    printed: CommandOutput
    label: string
    /** The exit codes that mean it went well. */
    goodCodes: number[]
    timeoutSeconds?: number
    secrets?: StepSecrets | null
  }
): Promise<void> {
  const { db, win, runId, projectPath, signal } = ctx
  const { cwd, env, printed, label, goodCodes, timeoutSeconds, secrets } = options
  return new Promise((resolve, reject) => {
    const child = spawnTree(command, [], { shell: true, cwd, env })
    killTreeOnAbort(child, signal)
    const [stdout, stderr] = [child.stdout, child.stderr].map((stream) => withoutSecrets(stream, secrets ?? null))
    captureOutput(stdout, stderr, printed)
    const allRead = secrets == null ? [] : [stdout, stderr].map((stream) => new Promise((done) => (stream == null ? done(null) : stream.once('end', done))))

    let timedOut = false
    const timer =
      timeoutSeconds != null
        ? setTimeout(() => {
            timedOut = true
            killTree(child)
          }, timeoutSeconds * 1000)
        : undefined

    const showLines = (input: NodeJS.ReadableStream | null, type: 'shell-stdout' | 'shell-stderr'): void => {
      if (input == null) return
      createInterface({ input }).on('line', (line) => {
        sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE,
          insertMessage(db, projectPath, runId, step.name, 'tool', type, line)
        )
      })
    }
    showLines(stdout, 'shell-stdout')
    showLines(stderr, 'shell-stderr')

    const ended = (code: number | null): void => {
      if (!timedOut) printed.exitCode = code
      if (signal?.aborted === true) reject(signal.reason)
      else if (timedOut) reject(new Error(`${label} "${step.name}" timed out after ${timeoutSeconds}s`))
      else if ((code == null || !goodCodes.includes(code)) && !step.continue_on_error) {
        reject(new Error(`${label} "${command}" exited with code ${code}`))
      } else resolve()
    }
    child.on('close', (code) => {
      clearTimeout(timer)
      if (allRead.length === 0) ended(code)
      else void Promise.all(allRead).then(() => ended(code))
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      if (step.continue_on_error) resolve()
      else reject(err)
    })
  })
}

/**
 * The same in the Isolated run space. What it blocked is shown, and the exit code
 * still decides: many programs only look for something that they can do without.
 */
async function runCommandInSpace(
  ctx: PipelineContext,
  step: RunShellStep | RunTestsStep,
  command: string,
  { cwd, env, printed, goodCodes, secrets }: { cwd: string; env: Record<string, string>; printed: CommandOutput; goodCodes: number[]; secrets?: Record<string, string> }
): Promise<void> {
  const { db, win, runId, projectPath, signal } = ctx
  const show = (role: AgentMessage['role'], type: AgentMessage['type'], text: string): void =>
    sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, insertMessage(db, projectPath, runId, step.name, role, type, text))
  if (ctx.spaceUse != null) ctx.spaceUse.used = true
  let line = ''
  const onOutput = (text: string): void => {
    printed.stdout += text
    printed.log += text
    const lines = (line + text).split(/\r?\n/)
    line = lines.pop() ?? ''
    for (const full of lines) show('tool', 'shell-stdout', full)
  }
  const record = await commandInSpace({ command }, { cwd, env, secrets, signal, onOutput })
  if (line !== '') show('tool', 'shell-stdout', line)
  signal?.throwIfAborted()
  if (record.blocked.length > 0) show('system', 'info', blockedInWords(record))
  printed.exitCode = record.exitCode
  if (step.continue_on_error === true) return
  if (record.stoppedBy != null) throw new Error(`Command "${command}": ${howItEnded(record, record.limits)}`)
  if (record.exitCode == null || !goodCodes.includes(record.exitCode)) throw new Error(`Command "${command}" exited with code ${record.exitCode}`)
}

/** Steps of one run that work side by side ask one after the other: a run waits for one answer of a step. */
const askingForSecrets = new Map<string, Promise<unknown>>()

function askAboutSecrets(ctx: PipelineContext, stepName: string): AskPerson {
  const stopped = (): Error => new Error(`A person did not let "${stepName}" use the vault.`)
  return {
    unlock: async (prompt) => {
      const stopWaiting = appVault().onceUnlocked(() => resolveGate(ctx.runId, stepName, 'approve'))
      try {
        const { decision } = await pauseForStopGate(ctx, stepName, 'vault-locked', { prompt, approveLabel: 'Go on', rejectLabel: 'Stop' })
        if (decision !== 'approve') throw stopped()
      } finally {
        stopWaiting()
      }
    },
    allow: async (prompt) => {
      const { decision } = await pauseForStopGate(ctx, stepName, 'secret-use', { prompt, approveLabel: 'Allow', rejectLabel: 'Don’t allow' })
      if (decision !== 'approve') throw stopped()
    }
  }
}

function oneAfterTheOther<T>(runId: string, act: () => Promise<T>): Promise<T> {
  const turn = (askingForSecrets.get(runId) ?? Promise.resolve()).then(act)
  const settled = turn.catch(() => undefined).finally(() => {
    if (askingForSecrets.get(runId) === settled) askingForSecrets.delete(runId)
  })
  askingForSecrets.set(runId, settled)
  return turn
}

async function giveSecrets(ctx: PipelineContext, step: PipelineStep, command: string): Promise<StepSecrets | null> {
  if (Object.keys(secretsOf(step)).length === 0) return null
  const by = { project: ctx.projectPath, pipeline: ctx.pipelineName, step: step.name, command }
  return oneAfterTheOther(ctx.runId, () => secretsForStep(step, by, appVault(), askAboutSecrets(ctx, step.name)))
}

/** What a tool has to be told about the vault, which only the app can open. */
async function secretFindings(ctx: PipelineContext, stepName: string, action: string, received: PortItem[], signal = ctx.signal): Promise<Record<string, string>> {
  if (action !== 'password-and-secrets-vault/check-refs') return {}
  const findings = await oneAfterTheOther(ctx.runId, () =>
    lookAtRefs({
      steps: Object.values(ctx.config.pipelines).flatMap((pipeline) => ensureGraph(pipeline).nodes.map(({ step }) => step)),
      received,
      log: getRunMessages(ctx.db, ctx.runId).map(({ content }) => content),
      vault: appVault(),
      ask: askAboutSecrets({ ...ctx, signal }, stepName)
    })
  )
  return { [SECRET_FINDINGS_ENV]: JSON.stringify(findings) }
}

/** The exit codes that a command's rules ask for. Without such a rule, only 0 means it went well. */
function goodExitCodes(node: GraphNode): number[] {
  const codes = node.rules.flatMap((r) =>
    r.condition?.source === 'exit-code' && r.governanceScope !== 'human' ? [r.condition.expectedExitCode ?? 0] : []
  )
  return codes.length > 0 ? codes : [0]
}

/** The step with its rules' own words added to its instructions, so that the agent knows them beforehand. */
function withRules(step: InvokeModelStep, rules: Rule[]): InvokeModelStep {
  const texts = rules.flatMap((r) => (r.text != null ? [`- ${r.text}`] : []))
  if (texts.length === 0) return step
  return { ...step, system_prompt: [step.system_prompt, `Rules:\n${texts.join('\n')}`].filter(Boolean).join('\n\n') }
}

/**
 * Grades the run so far on what a step's rules ask for, and shows the grades.
 * A grade that can't be had is an error: the rule must not count as met.
 */
async function gradeForRules(node: GraphNode, rules: Rule[], ctx: PipelineContext): Promise<RecordedResult | null> {
  const conditions = rules.flatMap((r) => (r.condition?.source === 'grade' ? [r.condition] : []))
  const dimensions = [...new Set(conditions.flatMap((c) => (c.dimension != null ? [c.dimension] : [])))]
  if (dimensions.length === 0) return null

  const { db, win, runId, projectPath } = ctx
  const pipeline = ctx.config.pipelines[ctx.pipelineName]
  const steps = [node.step, ...(pipeline != null ? ensureGraph(pipeline).nodes.map((n) => n.step) : [])]
  const grader = steps.find((s) => s.type === 'invoke-model') as InvokeModelStep | undefined
  const model = ctx.modelOverride ?? grader?.model
  if (model == null) throw new Error(`"${node.name}" has a rule about grades, but this pipeline has no agent to grade with.`)
  const grades = await gradeRun(buildTranscript(db, runId), dimensions, model)
  const missing = dimensions.filter((d) => !grades.some((g) => g.dimension === d))
  if (missing.length > 0) throw new Error(`"${node.name}" could not be graded on ${missing.join(', ')}.`)
  const text = `Graded ${grades.map((g) => `${g.dimension}: ${g.grade}`).join(', ')}`
  sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE,
    insertMessage(db, projectPath, runId, node.step.name, 'system', 'info', text)
  )
  return { kind: 'grade', grades, producedBy: 'agent' }
}

/** Whether what was recorded breaks a rule. A step that failed can't have earned its grade. */
function breaksRule(rule: Rule, recorded: RecordedResult): boolean {
  if (rule.kind === 'fallback' && (rule.condition == null || rule.condition.source === 'check')) {
    return isRecordedFailure(recorded)
  }
  if (rule.condition == null) return false
  return evaluateCondition(rule.condition, recorded) || (rule.condition.source === 'grade' && isRecordedFailure(recorded))
}

async function executeStep(
  node: GraphNode,
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext,
  waveStepId: string,
  inputs: StepInputs
): Promise<{
  inputTokens: number | null
  outputTokens: number | null
  checkPassed?: boolean
  exitCode?: number | null
  output: StepOutput
}> {
  const { db, win, runId, projectPath } = ctx
  const step: PipelineStep = node.step
  const reportItemsError = (message: string): void => {
    const msg = insertMessage(db, projectPath, runId, step.name, 'system', 'error', message)
    sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, msg)
  }
  const saveResult = (result: ToolResult): void => saveStepResult(db, waveStepId, result)

  const secretProblem = secretProblems(step)[0]
  if (secretProblem != null) throw new Error(`"${step.name}": ${secretProblem}.`)

  if (step.type === 'invoke-model') {
    const invokeStep = step as InvokeModelStep
    // M5-07: `invokeStep` is a live reference into `ctx.config.pipelines[...]`
    // (the same parsed object every run against this project shares — see
    // `executePipeline`/`startHandoffRun`), so an active override is applied
    // via a shallow copy, never by writing `invokeStep.model` in place. That
    // would corrupt the in-memory config (and, for `if-grade-below`/`per-item`
    // sub-pipelines, is the exact same object graph) for every subsequent run
    // in this process, not just this one.
    const libraryItems = [
      ...findStepLibraryItems(db, invokeStep.library ?? []),
      ...readImprovedSkills(projectPath, ctx.config.improvement_loop.dimensions)
    ]
    const effectiveStep = withRules(
      withLibraryItems(
        ctx.modelOverride != null ? { ...invokeStep, model: ctx.modelOverride } : invokeStep,
        libraryItems
      ),
      node.rules
    )
    const [providerName] = (effectiveStep.model ?? 'ollama').split('/')
    const provider = providerRegistry.get(providerName)
    if (!provider) throw new Error(missingProviderMessage(providerName))
    if (libraryItems.length > 0) {
      sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE,
        insertMessage(db, projectPath, runId, step.name, 'system', 'info', describeLibraryItems(libraryItems))
      )
    }

    let inputTokens: number | null = null
    let outputTokens: number | null = null
    // The agent's reply: what the next step receives, and what a
    // `plannerOutput: true` step's structured output is parsed from (M2-09).
    let rawOutput = ''
    /** What it returned besides its reply, when its ports ask for items. */
    let agentItems: PortItem[] | null = null

    const { text: inputText, images: inputImages } = describeInputs(inputs, ctx.taskId)
    const inSpace = effectiveStep.run_space === true
    // The terminal would run commands outside the run space, which has its own tool for them
    const attachedServers = (effectiveStep.mcp_servers ?? []).filter((name) => !inSpace || name !== TERMINAL_SERVER)
    const attachedTools = bindTools(toolsForServers(attachedServers), worktreePath, ctx.signal)
    let closeServers = async (): Promise<void> => undefined
    const agentEnded = new AbortController()

    try {
      const ownServers = attachedServers.filter((name) => ![...mcpTools.values()].some((tool) => tool.serverName === name))
      if (ownServers.length > 0) {
        const servers = await startToolServers(ownServers, providerContext.mcpServerDefinitions ?? {}, worktreePath, ctx.signal)
        // Those that start servers themselves only skip one that fails, so it was tried first.
        if (PROVIDERS_THAT_START_SERVERS.has(providerName)) await servers.close()
        else {
          closeServers = servers.close
          for (const [name, tool] of servers.tools) attachedTools.set(name, tool)
        }
      }
      // An agent can stop waiting for a person. Nothing may run for it after that.
      const toolSignal = ctx.signal != null ? AbortSignal.any([ctx.signal, agentEnded.signal]) : agentEnded.signal
      const ownTools = agentTools(effectiveStep.tools ?? [], {
        received: [...inputs.items, ...inputs.feedback].filter((item) => item !== ctx.taskItem),
        task: () => taskAsItem(db, ctx.taskId),
        env: { runId, pipelineName: ctx.pipelineName, stepName: step.name, stepKey: stepKey(ctx, node) },
        cwd: worktreePath,
        signal: toolSignal,
        approve: async (prompt) => (await pauseForStopGate({ ...ctx, signal: toolSignal }, step.name, 'tool-approval', { prompt, approveLabel: 'Allow', rejectLabel: 'Don’t allow' })).decision === 'approve',
        findings: (action, items) => secretFindings(ctx, step.name, action, items, toolSignal),
        onUse: (use) => recordToolUse(db, waveStepId, use),
        onItems: (items) => {
          attachToTask(db, ctx.taskId, attachmentsOf(items, ctx.taskId))
          tickDone(db, ctx.taskId, items)
        }
      })
      if (inSpace) {
        if (ctx.spaceUse != null) ctx.spaceUse.used = true
        const runSpaceTool = runCommandTool({
          cwd: worktreePath,
          env: providerContext.portEnv,
          signal: toolSignal,
          onUse: (use) => recordToolUse(db, waveStepId, use),
          onBlocked: (record) => sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, insertMessage(db, projectPath, runId, step.name, 'system', 'info', blockedInWords(record)))
        })
        ownTools.set(runSpaceTool.name, runSpaceTool)
      }
      let agentStep: InvokeModelStep = { ...effectiveStep, mcp_servers: attachedServers }
      let serverDefinitions = providerContext.mcpServerDefinitions
      if (ownTools.size > 0 && PROVIDERS_THAT_START_SERVERS.has(providerName) && !PROVIDERS_WITH_OWN_TOOLS.has(providerName)) {
        const bridge = await openAgentBridge(ownTools)
        const closeOthers = closeServers
        closeServers = async () => void (await Promise.allSettled([bridge.close(), closeOthers()]))
        agentStep = { ...effectiveStep, mcp_servers: [...attachedServers, SHOPFLOOR_SERVER] }
        serverDefinitions = { ...serverDefinitions, [SHOPFLOOR_SERVER]: bridge.server }
      } else {
        for (const [name, tool] of ownTools) attachedTools.set(name, tool)
      }

      const ask = async (inputTexts: string[], endWith?: ReturnType<typeof itemsQuestion>): Promise<string> => {
        let reply = ''
        const rawStream = provider.execute(agentStep, {
          ...providerContext,
          mcpServerDefinitions: serverDefinitions,
          ...(attachedTools.size > 0 ? { mcpTools: attachedTools } : {}),
          ...(endWith != null ? { endWith } : {}),
          ...(inputTexts.length > 0 ? { inputText: inputTexts.join('\n\n') } : {}),
          ...(inputImages.length > 0 ? { images: [...(providerContext.images ?? []), ...inputImages] } : {})
        })
        // Providers in this set execute attached tools themselves and already emit tool-call/tool-result
        // messages directly — wrapping their stream here would double-dispatch.
        const stream =
          attachedTools.size > 0 && !NATIVE_TOOL_CALLING_PROVIDERS.has(providerName)
            ? runToolLoop(rawStream, attachedTools)
            : rawStream
        let input: number | null = null
        let output: number | null = null
        for await (const agentMsg of stream) {
          if (agentMsg.inputTokens != null) input = agentMsg.inputTokens
          if (agentMsg.outputTokens != null) output = agentMsg.outputTokens
          if (agentMsg.type === 'token') reply += agentMsg.content
          const dbType: AgentMessage['type'] =
            agentMsg.type === 'token' ||
            agentMsg.type === 'error' ||
            agentMsg.type === 'tool-call' ||
            agentMsg.type === 'tool-result'
              ? agentMsg.type
              : 'info'
          const role: AgentMessage['role'] =
            agentMsg.type === 'error' ? 'system' : agentMsg.type === 'tool-result' ? 'tool' : 'assistant'
          const msg = insertMessage(db, projectPath, runId, step.name, role, dbType, agentMsg.content, agentMsg.images)
          sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, msg)
        }
        // Each try costs tokens
        if (input != null) inputTokens = (inputTokens ?? 0) + input
        if (output != null) outputTokens = (outputTokens ?? 0) + output
        return reply
      }

      const inputTexts = inputText !== '' ? [inputText] : []
      const types = agentItemTypes(node)
      if (types.length === 0) rawOutput = await ask(inputTexts)
      for (let tries = 0, problem = ''; types.length > 0; tries++) {
        const file = await newItemsFile(worktreePath)
        const again = tries > 0 ? [correctionInstruction(problem, rawOutput)] : []
        rawOutput = PROVIDERS_WITH_FORMATS.has(providerName)
          ? await ask([...inputTexts, `After your work you are asked for these items for the next step: ${types.join(', ')}.`, ...again], itemsQuestion(types))
          : await ask([...inputTexts, itemsInstruction(types, node, file), ...again])
        ctx.signal?.throwIfAborted()
        const returned = await readAgentItems(worktreePath, file, rawOutput, node)
        if ('items' in returned) {
          agentItems = returned.items
          break
        }
        problem = returned.problem
        if (tries === MAX_CORRECTIONS) {
          throw new Error(`"${step.name}" did not return items Shopfloor can use, also after ${MAX_CORRECTIONS} corrections. ${problem}`)
        }
        sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE,
          insertMessage(db, projectPath, runId, step.name, 'system', 'info', `Asked to correct the items it returned. ${problem}`)
        )
      }
    } catch (err) {
      if (!step.continue_on_error || ctx.signal?.aborted === true) throw err
      const msg = insertMessage(
        db,
        projectPath,
        runId,
        step.name,
        'system',
        'error',
        (err as Error).message
      )
      sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, msg)
      if (rawOutput === '') rawOutput = (err as Error).message
    } finally {
      agentEnded.abort(new Error('The agent has ended'))
      await closeServers()
    }

    // M2-09: whether this planner step's output actually validated becomes
    // this node's own recorded "check" result (see runNode) — a malformed/
    // missing structured output is never guessed at from the raw text, only
    // reported as a failed check for whatever rule (if any) is attached to
    // this node to act on.
    const checkPassed =
      invokeStep.plannerOutput === true ? tryStorePlannerOutput(runId, step.name, rawOutput) : undefined

    const reply: StepOutput = { kind: 'text', text: rawOutput.trim() }
    if (agentItems == null) return { inputTokens, outputTokens, checkPassed, output: reply }

    const from = { tool: `Agent "${step.name}"`, madeBy: `the ${ctx.pipelineName} pipeline`, at: new Date().toISOString(), runId, step: step.name }
    attachToTask(
      db,
      ctx.taskId,
      agentItems
        .filter((item) => item.type !== 'task')
        .map((item, i) => ({ id: `${stepKey(ctx, node)}/agent/${i}`, name: itemName(item), item, from }))
    )
    const made: PortItem[] = agentItems
    const ports = Object.fromEntries(
      node.outputPorts.map((p) => [p.id, canBeText(p.type) ? itemsOnPort(reply, p.id, p) : made.filter((item) => item.type === p.type)])
    )
    return { inputTokens, outputTokens, checkPassed, output: { kind: 'ports', ports } }
  } else if (step.type === 'human-gate') {
    const gateStep = step as HumanGateStep
    blockWaveStep(db, waveStepId)
    const { decision } = await pauseForStopGate(ctx, step.name, 'human-gate', {
      prompt: gateStep.prompt,
      approveLabel: gateStep.approve_label,
      rejectLabel: gateStep.reject_label
    })

    const msg = insertMessage(
      db,
      projectPath,
      runId,
      step.name,
      'system',
      'info',
      `Human gate ${decision === 'approve' ? 'approved' : 'rejected'}`
    )
    sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, msg)

    if (decision === 'reject' && !step.continue_on_error) {
      throw new Error(`Human gate "${step.name}" was rejected`)
    }

    const outcome = `"${step.name}" was ${decision === 'approve' ? 'approved' : 'rejected'}`
    return { inputTokens: null, outputTokens: null, output: passOn(inputs, outcome) }
  } else if (step.type === 'if-grade-below') {
    const ifStep = step as IfGradeBelowStep
    const transcript = buildTranscript(db, runId)
    const gradingModel = ctx.config.pipelines[ctx.pipelineName]?.steps.find(
      (s) => s.type === 'invoke-model'
    ) as { model?: string } | undefined

    // `if-grade-below` is expressed through the general rule model (M1-04):
    // a synthetic branch rule whose condition reads the recorded grade —
    // this is the one branching decision function (`evaluateCondition`)
    // every rule-governed branch in the graph goes through, not a second
    // parallel mechanism.
    let branchName: string | undefined
    if (gradingModel?.model != null) {
      const [grade] = await gradeRun(transcript, [ifStep.dimension], gradingModel.model)
      const condition = { source: 'grade' as const, dimension: ifStep.dimension, threshold: ifStep.threshold }
      const result: RecordedResult = { kind: 'grade', grades: grade != null ? [grade] : [] }
      const takeThen = evaluateCondition(condition, result)
      branchName = takeThen ? ifStep.then_pipeline : ifStep.else_pipeline
      recordGradeBranchRoute(db, runId, step.name, ifStep.dimension, takeThen ? 'then' : 'else')
    }

    const branchPipeline = branchName != null ? ctx.config.pipelines[branchName] : undefined
    const passed = passOn(inputs, `"${step.name}" is done`)
    if (branchPipeline == null) return { inputTokens: null, outputTokens: null, output: passed }

    const items = await runSubPipeline(branchPipeline, ctx, worktreePath, providerContext, [
      ...inputs.items,
      ...inputs.feedback
    ])
    return { inputTokens: null, outputTokens: null, output: { kind: 'items', items } }
  } else if (step.type === 'custom') {
    const customStep = step as CustomStep
    const outputsPath = join(worktreePath, '.shopfloor-step-outputs', `${step.name}.json`)

    // M3-02: declared file-overlap guard, before this step's command runs —
    // see guardFileOverlap's own comment for why this is a developer
    // declaration (`touches_files`) rather than real write interception.
    for (const filePath of customStep.touches_files ?? []) {
      await guardFileOverlap(ctx, step.name, filePath)
    }

    const env = { ...withShopfloorCommand(process.env) }
    for (const inputName of customStep.inputs ?? []) {
      const value = process.env[inputName]
      if (value != null) env[inputName.toUpperCase()] = value
    }
    if (customStep.outputs != null && customStep.outputs.length > 0) {
      env.SHOPFLOOR_OUTPUTS_PATH = outputsPath
      await mkdir(join(worktreePath, '.shopfloor-step-outputs'), { recursive: true })
    }

    const call = toolCall(customStep)
    const toolAction = call != null ? findToolAction(`${call.tool}/${call.action}`) : undefined
    if (toolAction?.action.approval != null) {
      const { tool, action } = toolAction
      const prompt = [`${tool.name}: ${action.name}.`, action.approval, ...Object.entries(call?.options ?? {}).map(([name, value]) => `${name}: ${value === true ? 'yes' : value}`)].join('\n')
      const { decision } = await pauseForStopGate(ctx, step.name, 'tool-approval', { prompt, approveLabel: 'Allow', rejectLabel: 'Don’t allow' })
      if (decision !== 'approve') throw new Error(`A person did not allow "${action.name}".`)
      env.SHOPFLOOR_APPROVED = '1'
    }
    if (call != null) Object.assign(env, await secretFindings(ctx, step.name, `${call.tool}/${call.action}`, [...inputs.items, ...inputs.feedback]))
    const secrets = await giveSecrets(ctx, step, customStep.exec)

    const { output, exitCode } = await runCommandWithItems(
      ctx,
      node,
      inputs,
      reportItemsError,
      saveResult,
      (itemEnv, printed) =>
        runCommand(ctx, customStep, customStep.exec, {
          cwd: worktreePath,
          env: { ...env, ...secrets?.env, ...itemEnv },
          printed,
          label: 'Custom step',
          goodCodes: goodExitCodes(node),
          timeoutSeconds: customStep.timeout,
          secrets
        }),
      undefined,
      secrets != null ? { given: secrets, cwd: worktreePath } : null
    )

    if (customStep.outputs != null && customStep.outputs.length > 0) {
      try {
        const raw = await readFile(outputsPath, 'utf8')
        const outputs = JSON.parse(raw) as Record<string, unknown>
        stepOutputs.set(`${runId}:${step.name}`, outputs)
      } catch {
        // No outputs file written — leave stepOutputs unset for this step
      }
    }

    return { inputTokens: null, outputTokens: null, exitCode, output }
  } else if (step.type === 'run-shell' || step.type === 'run-tests') {
    const command: string =
      step.type === 'run-tests' ? ((step as RunTestsStep).command ?? 'pnpm test') : (step as RunShellStep).command
    const inSpace = (step as RunShellStep | RunTestsStep).run_space === true

    // M3-02: same declared file-overlap guard as the 'custom' branch above —
    // only 'run-shell' declares touches_files (run-tests steps don't write
    // product files in the sense this guard is for).
    if (step.type === 'run-shell') {
      for (const filePath of (step as RunShellStep).touches_files ?? []) {
        await guardFileOverlap(ctx, step.name, filePath)
      }
    }

    // There, variables go through a file
    if (inSpace && process.platform === 'win32' && Object.keys(secretsOf(step)).length > 0) throw new Error(`"${step.name}" can't get a secret in the Isolated run space on Windows, because it would be written to disk.`)
    const secrets = await giveSecrets(ctx, step, command)

    const { output, exitCode } = await runCommandWithItems(
      ctx,
      node,
      inputs,
      reportItemsError,
      saveResult,
      (itemEnv, printed) =>
        inSpace
          ? runCommandInSpace(ctx, step as RunShellStep | RunTestsStep, command, {
              cwd: worktreePath,
              env: { ...providerContext.portEnv, ...secrets?.env, ...itemEnv },
              printed,
              goodCodes: goodExitCodes(node),
              secrets: secrets?.hidden
            })
          : runCommand(ctx, step as RunShellStep | RunTestsStep, command, {
              cwd: worktreePath,
              env: { ...withShopfloorCommand(process.env), ...secrets?.env, ...itemEnv },
              printed,
              label: 'Command',
              goodCodes: goodExitCodes(node),
              secrets
            }),
      inSpace ? join(worktreePath, '.shopfloor-step-outputs') : undefined,
      secrets != null ? { given: secrets, cwd: worktreePath } : null
    )

    return { inputTokens: null, outputTokens: null, exitCode, output }
  } else if (step.type === 'handoff') {
    const handoffStep = step as HandoffStep
    if (handoffStep.humanStop === true) {
      const { decision } = await pauseForStopGate(ctx, step.name, 'handoff-stop', {})
      if (decision === 'reject') {
        if (!step.continue_on_error) {
          throw new Error(`Handoff "${step.name}" was rejected before the next pipeline started`)
        }
        return { inputTokens: null, outputTokens: null, output: passOn(inputs, `"${step.name}" was rejected`) }
      }
    }

    await startHandoffRun(ctx, handoffStep, [...inputs.items, ...inputs.feedback])
    return { inputTokens: null, outputTokens: null, output: passOn(inputs, `"${step.name}" is done`) }
  } else if (step.type === 'per-item') {
    const perItemStep = step as PerItemStep
    const subPipeline = ctx.config.pipelines[perItemStep.subPipelineName]
    if (subPipeline == null) {
      throw new Error(
        `Per-item node "${step.name}" references unknown pipeline "${perItemStep.subPipelineName}"`
      )
    }

    // M2-09: when this node names a planner step whose structured output
    // actually validated, that task list — not the items on its ports —
    // governs both how many sub-pipeline runs are dispatched and the order
    // they start in: one run per task, a dependent task's run never starting
    // until every task it `dependsOn` has completed (`dispatchPlannerOrderedRuns`).
    // Otherwise one nested run per item received, all dispatched immediately
    // with no ordering between them (M2-08) — the same in-process mechanism
    // `if-grade-below`'s branch pipelines use above, not `startHandoffRun`,
    // which returns before the run it starts has finished.
    //
    // Each run gets its own item, plus whatever a loop sent back: that says
    // what was wrong last time, so it isn't an item to process itself. A node
    // that was never sent anything still runs once; one that was sent an
    // empty list has nothing to do.
    const plannerOutput =
      perItemStep.plannerStepName != null ? getPlannerOutput(ctx.runId, perItemStep.plannerStepName) : undefined
    const runFor = (items: PortItem[], index = 0): Promise<PortItem[]> =>
      runSubPipeline(subPipeline, { ...ctx, itemPath: `${ctx.itemPath ?? ''}${step.name} ${index + 1}/` }, worktreePath, providerContext, [...items, ...inputs.feedback])

    // The run's own task only comes along: it is an item to process when it came alone.
    const others = inputs.items.filter((item) => item !== ctx.taskItem)
    const items = others.length > 0 ? others : inputs.items

    let runs: Promise<PortItem[]>[]
    if (plannerOutput != null) {
      runs = dispatchPlannerOrderedRuns(plannerOutput.tasks, (task) => runFor([{ type: 'task', value: { ...task, title: task.name } }], plannerOutput.tasks.indexOf(task)))
    } else if (inputs.items.length === 0 && !inputs.received) {
      runs = [runFor([])]
    } else {
      runs = items.map((item, i) => runFor([item], i))
    }
    const values: unknown[] = plannerOutput?.tasks ?? items.map((item) => item.value)
    runs.forEach((run, i) => trackItemRun(ctx, step.name, nameOfItem(values[i], i), run))

    if (perItemStep.waitForAll) {
      // Join semantics (M2-08 AC): this node's own output never fires until
      // every one of the N dispatched sub-pipeline runs has completed —
      // mirrors the "every inbound edge must have delivered" rule in
      // `runGraph`, applied across per-item runs instead of across edges.
      // Results keep the order of the items, not the order runs finished in.
      const results = await Promise.all(runs)
      return { inputTokens: null, outputTokens: null, output: { kind: 'items', items: results.flat() } }
    } else {
      // waitForAll: false — chosen semantics (documented per ticket AC,
      // not left ambiguous): fire immediately after dispatch, without
      // waiting for any run to finish. Mirrors the existing fire-and-forget
      // idiom `startHandoffRun`/`submitRun` use elsewhere in this file for
      // "start other work and move on" rather than inventing a second
      // idiom for the same idea. (The alternative, fire-on-first-
      // completion, was rejected: "first" would be non-deterministic
      // across concurrently-dispatched runs, making this node's forwarding
      // time — and any test asserting it — flaky.)
      for (const run of runs) {
        void run.catch((err) => {
          // A background per-item run's failure must never crash the node
          // that already fired its own output, nor the overall pipeline run
          // — it's recorded via the sub-pipeline's own wave steps same as
          // any other run; this is just a best-effort extra breadcrumb.
          // Swallowed in its own try/catch too: this can fire arbitrarily
          // late (well after the dispatching node, or even the whole run,
          // has finished), including after the run's own db connection has
          // closed — that must never surface as an unhandled rejection.
          try {
            insertMessage(
              ctx.db,
              ctx.projectPath,
              ctx.runId,
              step.name,
              'system',
              'error',
              `Per-item background run failed: ${err instanceof Error ? err.message : String(err)}`
            )
          } catch {
            // Non-fatal — see comment above.
          }
        })
      }
    }

    // The runs haven't produced anything yet, so the next step gets the items
    // they were started with.
    return { inputTokens: null, outputTokens: null, output: passOn(inputs, `"${step.name}" started`) }
  } else {
    // Unknown step type
    const msg = insertMessage(
      db,
      projectPath,
      runId,
      step.name,
      'system',
      'info',
      `Skipping unknown step type: ${step.type}`
    )
    sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, msg)
    return { inputTokens: null, outputTokens: null, output: passOn(inputs, `"${step.name}" was skipped`) }
  }
}

/**
 * M1-08: starts the receiving pipeline as its own fresh run (own run id, own
 * task row) — not a nested `runGraph` call the way `if-grade-below`'s branch
 * pipeline is, since a handoff is a top-level run of its own, same project
 * or a different one. Critically, the *receiving* project's own
 * shopfloor.yaml/rules govern it: this always re-parses the target's YAML
 * from disk rather than reusing `ctx.config`, even for a same-project
 * handoff to a different pipeline in that same file.
 */
async function startHandoffRun(ctx: PipelineContext, step: HandoffStep, inputItems: PortItem[]): Promise<void> {
  const targetProjectPath = step.targetProjectPath ?? ctx.projectPath
  const sameProject = targetProjectPath === ctx.projectPath

  const targetDb = sameProject
    ? ctx.db
    : getDatabase(join(targetProjectPath, '.shopfloor', 'state.db'), 'project')

  const yamlContent = await readFile(join(targetProjectPath, 'shopfloor.yaml'), 'utf8')
  const { config: targetConfig, errors } = parseShopfloorYaml(yamlContent, step.targetPipelineName)
  if (targetConfig == null || errors.length > 0) {
    throw new Error(
      `Handoff target "${targetProjectPath}" has an invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`
    )
  }

  const targetProjectRow = ctx.globalDb
    .prepare('SELECT id FROM projects WHERE path = ?')
    .get(targetProjectPath) as { id: string } | undefined
  // Falls back to the sender's projectId only for the (same-project) case
  // where the lookup is for ctx.projectPath itself and should always match;
  // an unregistered *different* project is a configuration error, not
  // silently tolerated, since recorded wave/run telemetry would otherwise
  // be attributed to the wrong project.
  if (!sameProject && targetProjectRow == null) {
    throw new Error(`Handoff target project "${targetProjectPath}" is not registered`)
  }
  const targetProjectId = targetProjectRow?.id ?? ctx.projectId
  ensureProjectRow(targetDb, { id: targetProjectId, name: basename(targetProjectPath), path: targetProjectPath })

  const taskId = crypto.randomUUID()
  const now = Date.now()
  targetDb
    .prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
       VALUES (?, ?, ?, '', 'pending', ?, ?)`
    )
    .run(taskId, targetProjectId, `Handoff from "${ctx.pipelineName}" (run ${ctx.runId})`, now, now)

  // The new run has a task of its own, which takes over what this one's carries.
  const own = (item: PortItem): boolean => item.type === 'task' && (item.value as Partial<TaskItem> | null)?.id === ctx.taskId
  attachToTask(targetDb, taskId, attachmentsOf(inputItems, ctx.taskId))

  await submitRun({
    db: targetDb,
    globalDb: ctx.globalDb,
    win: ctx.win,
    projectId: targetProjectId,
    projectPath: targetProjectPath,
    taskId,
    config: targetConfig,
    pipelineName: step.targetPipelineName,
    entryPointId: step.targetEntryPointId,
    inputItems: inputItems.filter((item) => !own(item)),
    startChain: ctx.startChain
  })
}

// ---------------------------------------------------------------------------
// Pipeline executor (public)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Graph executor — replaces the old linear runSteps() walk (M1-03). Runs a
// pipeline's node graph respecting port gating (a node starts only once
// every required input port has an item, delivered only by the edge
// directly connected to it — never any earlier node) and parallel join (a
// node with several inbound edges waits for every one of them). Per-node
// rules (branch/loop/fallback, M1-04) decide which outbound edge(s) fire.
// ---------------------------------------------------------------------------

async function runNode(
  node: GraphNode,
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext,
  inputs: StepInputs,
  takeover: AbortSignal
): Promise<{ recorded: RecordedResult; error: Error | null; output: StepOutput }> {
  const { db, win, runId } = ctx
  const step = node.step
  const waveStepId = startWaveStep(db, runId, step.name, step.type)
  sendToWindow(win, IPC_CHANNELS.RUN_STEP_STARTED, { runId, stepName: step.name, stepType: step.type })

  try {
    const { inputTokens, outputTokens, checkPassed, exitCode, output } = await executeStep(
      node,
      ctx,
      worktreePath,
      providerContext,
      waveStepId,
      inputs
    )
    if (checkPassed !== false) refuseTextForOtherTypes(output, node)
    saveStepItems(db, waveStepId, allItems(output, node))
    completeWaveStep(db, waveStepId, true, inputTokens, outputTokens)
    sendToWindow(win, IPC_CHANNELS.RUN_STEP_COMPLETED, {
      runId,
      stepName: step.name,
      success: true,
      inputTokens,
      outputTokens
    })
    // M2-09: a planner step that ran without throwing but whose structured
    // output never validated (`checkPassed === false`) is still recorded as
    // a failed "check" — the same `RecordedResult` discipline every other
    // rule condition in this graph already reads, so a fallback/branch rule
    // attached to this node (e.g. a 'locked' tier, M2-09's "locked rule"
    // option) can act on it with no new RuleKind needed. Every other step
    // type leaves `checkPassed` undefined and keeps today's always-true
    // result, unchanged.
    // Every node `runNode` actually executes is agent-produced by definition
    // — the only path that ever records 'human' is manual-takeover's
    // 'human-resolved' resolution in runGraph below, which skips calling
    // runNode entirely.
    const recorded: RecordedResult = { kind: 'check', passed: checkPassed !== false, exitCode, producedBy: 'agent' }
    return { recorded, error: null, output }
  } catch (err) {
    if (takeover.aborted) {
      // Not a failure: the person carries on from here.
      interruptWaveStep(db, waveStepId)
      throw err
    }
    // A check that fails says what it found
    if (err instanceof CommandFailure && err.output.kind === 'ports') saveStepItems(db, waveStepId, allItems(err.output, node))
    completeWaveStep(db, waveStepId, false, null, null)
    sendToWindow(win, IPC_CHANNELS.RUN_STEP_COMPLETED, {
      runId,
      stepName: step.name,
      success: false
    })
    // A fallback rule routes a recorded failure to its own edge; a loop
    // rule may also want to see the failure (e.g. "loop back until the
    // check passes") before deciding whether to retry. Either way the
    // failure is still recorded truthfully — nothing here pretends the run
    // succeeded; the caller rethrows `error` itself if neither rule ends up
    // claiming it.
    // A rule about grades judges finished work. It says nothing about a step that broke down.
    const hasRecoveryRule = node.rules.some((r) => r.kind !== 'judgment-call' && r.condition?.source !== 'grade')
    const error = err instanceof Error ? err : new Error(String(err))
    if (!hasRecoveryRule) throw error
    const output: StepOutput = err instanceof CommandFailure ? err.output : { kind: 'text', text: error.message, failed: true }
    const exitCode = err instanceof CommandFailure ? err.exitCode : null
    return { recorded: { kind: 'failure', exitCode, producedBy: 'agent' }, error, output }
  }
}

/** Runs a node that a person can take over while it runs. Returns null when they did. */
async function runNodeUnlessTakenOver(
  node: GraphNode,
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext,
  inputs: StepInputs
): Promise<Awaited<ReturnType<typeof runNode>> | null> {
  const key = gateKey(ctx.runId, node.step.name)
  const takeover = new AbortController()
  const signal = ctx.signal != null ? AbortSignal.any([ctx.signal, takeover.signal]) : takeover.signal
  runningSteps.set(key, takeover)
  try {
    const result = await runNode(node, { ...ctx, signal }, worktreePath, { ...providerContext, signal }, inputs, takeover.signal)
    return takeover.signal.aborted ? null : result
  } catch (err) {
    if (takeover.signal.aborted && ctx.signal?.aborted !== true) return null
    throw err
  } finally {
    if (runningSteps.get(key) === takeover) runningSteps.delete(key)
  }
}

/**
 * Runs another pipeline inside this run and returns its result. The run's own
 * entry point and starting items belong to the outer pipeline only.
 */
function runSubPipeline(
  pipeline: Pipeline,
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext,
  inputItems: PortItem[]
): Promise<PortItem[]> {
  return runGraph(pipeline, { ...ctx, entryPointId: undefined, taskItem: undefined, inputItems }, worktreePath, providerContext)
}

/**
 * Runs a pipeline as a graph and returns its result: the items of every node
 * that had nowhere further to send them. `ensureGraph` migrates `pipeline.steps` on the
 * spot if the pipeline hasn't been migrated to a graph yet (defense in depth
 * — by the time a pipeline reaches here via the YAML parser/AST service it
 * should already carry `nodes`, but this keeps the executor correct for a
 * bare in-memory `Pipeline` too, e.g. a branch pipeline built by hand in a
 * test).
 */
async function runGraph(
  pipeline: Pipeline,
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext
): Promise<PortItem[]> {
  const { runId } = ctx
  const startItems = ctx.inputItems ?? []
  const { nodes, edges, entryPoints } = ensureGraph(pipeline)
  if (nodes.length === 0) return startItems

  const nodesById = new Map(nodes.map((n) => [n.id, n]))
  const loopBackEdgeIds = new Set(
    nodes.flatMap((n) => n.rules.filter((r) => r.kind === 'loop' && r.loopBackEdgeId != null).map((r) => r.loopBackEdgeId as string))
  )
  // Inbound/outbound edges, excluding loop-back edges — those only fire when
  // a loop rule explicitly decides to loop, not as part of normal forward
  // propagation (which would otherwise look like an unsatisfiable cycle).
  const inboundOf = new Map<string, Edge[]>()
  const outboundOf = new Map<string, Edge[]>()
  for (const edge of edges) {
    if (loopBackEdgeIds.has(edge.id)) continue
    inboundOf.set(edge.targetNodeId, [...(inboundOf.get(edge.targetNodeId) ?? []), edge])
    outboundOf.set(edge.sourceNodeId, [...(outboundOf.get(edge.sourceNodeId) ?? []), edge])
  }
  const edgesById = new Map(edges.map((e) => [e.id, e]))

  // What each edge last delivered. An edge that is missing here has not
  // delivered; one holding an empty list has, with nothing to pass on.
  const edgeItems = new Map<string, PortItem[]>()
  // Edges the run went past without taking, such as the other side of a branch.
  const passedBy = new Set<string>()
  // nodeId -> what the run itself (not another node) put on its input ports.
  const seedItems = new Map<string, Array<{ portId: string; item: PortItem }>>()
  const results = new Map<string, PortItem[]>()
  const executed = new Set<string>()
  const queued = new Set<string>()
  const loopIterations = new Map<string, number>()

  function addSeedItem(nodeId: string, portId: string | undefined, item: PortItem): void {
    if (portId == null) return
    seedItems.set(nodeId, [...(seedItems.get(nodeId) ?? []), { portId, item }])
  }

  /** Everything a node has received so far, in the order its edges are declared. */
  function inputsOf(nodeId: string): StepInputs {
    const inputs: StepInputs = { ports: {}, items: [], feedback: [], received: false }
    const add = (portId: string, items: PortItem[], isFeedback: boolean): void => {
      if (!isFeedback) inputs.received = true
      inputs.ports[portId] = [...(inputs.ports[portId] ?? []), ...items]
      ;(isFeedback ? inputs.feedback : inputs.items).push(...items)
    }
    for (const { portId, item } of seedItems.get(nodeId) ?? []) add(portId, [item], false)
    for (const edge of edges) {
      const items = edge.targetNodeId === nodeId ? edgeItems.get(edge.id) : undefined
      if (items != null) add(edge.targetPortId, items, loopBackEdgeIds.has(edge.id))
    }
    return inputs
  }

  /** Nothing will come along this edge, so steps after it stop waiting for it, or are passed by themselves. */
  function passBy(edge: Edge): void {
    if (passedBy.has(edge.id)) return
    passedBy.add(edge.id)
    const inbound = inboundOf.get(edge.targetNodeId) ?? []
    if (inbound.every((e) => passedBy.has(e.id))) (outboundOf.get(edge.targetNodeId) ?? []).forEach(passBy)
    else enqueueIfReady(edge.targetNodeId)
  }

  function deliver(edge: Edge, output: StepOutput): void {
    passedBy.delete(edge.id)
    const port = nodesById.get(edge.sourceNodeId)?.outputPorts.find((p) => p.id === edge.sourcePortId)
    edgeItems.set(edge.id, itemsOnPort(output, edge.sourcePortId, port))
    enqueueIfReady(edge.targetNodeId)
  }

  function reachableFrom(nodeIds: Iterable<string>, next: (id: string) => string[]): Set<string> {
    const seen = new Set(nodeIds)
    for (const id of seen) for (const other of next(id)) seen.add(other)
    return seen
  }

  /**
   * Makes the nodes between a loop's target and the node that loops ready to
   * run again, forgetting what they passed each other last time. So are side
   * branches that meet the looping node's path again further on, or the join
   * there would mix old and new items. A side branch that never comes back is
   * left alone, so a handoff on it isn't started twice.
   */
  function resetLoop(targetId: string, loopingId: string): void {
    const targetsOf = (id: string): string[] => (outboundOf.get(id) ?? []).map((e) => e.targetNodeId)
    const sourcesOf = (id: string): string[] => (inboundOf.get(id) ?? []).map((e) => e.sourceNodeId)
    const after = reachableFrom([targetId], targetsOf)
    const before = reachableFrom(reachableFrom([loopingId], targetsOf), sourcesOf)
    const body = new Set([targetId, ...[...after].filter((id) => before.has(id))])
    for (const id of body) executed.delete(id)
    for (const edge of edges) {
      if (body.has(edge.sourceNodeId)) passedBy.delete(edge.id)
      if (body.has(edge.sourceNodeId) && body.has(edge.targetNodeId)) edgeItems.delete(edge.id)
    }
  }

  function isReady(nodeId: string): boolean {
    const node = nodesById.get(nodeId)
    if (node == null) return false
    const inbound = inboundOf.get(nodeId) ?? []
    // Parallel join: every inbound edge must have delivered, not just enough
    // raw item count on the port it happens to share. Edges the run went past
    // don't count, as long as something arrived.
    if (!inbound.every((e) => edgeItems.has(e.id) || passedBy.has(e.id))) return false
    if (inbound.length > 0 && !inbound.some((e) => edgeItems.has(e.id))) return false
    const { ports } = inputsOf(nodeId)
    return node.inputPorts.every((port) => (ports[port.id]?.length ?? 0) >= port.minItems)
  }

  const queue: string[] = []
  function enqueueIfReady(nodeId: string): void {
    if (executed.has(nodeId) || queued.has(nodeId)) return
    if (!isReady(nodeId)) return
    queued.add(nodeId)
    queue.push(nodeId)
  }

  /**
   * Gives a first step the run's own task, on a port that takes one. It comes
   * after what the run was started with, which is what the step is to work on.
   */
  function addTask(node: GraphNode): void {
    if (ctx.taskItem == null) return
    const port = node.inputPorts.find((p) => p.type === 'task') ?? node.inputPorts.find((p) => p.type === 'any' || p.allowsMixedTypes)
    addSeedItem(node.id, port?.id, ctx.taskItem)
  }

  // Seed (M1-08): when the run was started from a *named* entry point, only
  // that entry point's target node seeds the run, fed by its
  // `defaultInputItems` — this is how an `EntryPoint`'s `kind` actually
  // matters at run-start time now, rather than being inert metadata. With no
  // entry point named, fall back to the original seeding (every node with no
  // inbound edges), unchanged for every pre-existing caller.
  if (ctx.entryPointId != null) {
    const entryPoint = entryPoints.find((e) => e.id === ctx.entryPointId)
    if (entryPoint == null) throw new Error(`Unknown entry point "${ctx.entryPointId}"`)
    const targetNode = nodesById.get(entryPoint.targetNodeId)
    const targetPortId = entryPoint.targetPortId ?? targetNode?.inputPorts[0]?.id
    for (const item of entryPoint.defaultInputItems ?? []) {
      const problem = itemProblem(item)
      if (problem != null) throw new Error(`The pipeline's starting items can't be used: ${problem}`)
      addSeedItem(entryPoint.targetNodeId, targetPortId, item)
    }
    if (targetNode != null) {
      for (const item of startItems) addSeedItem(targetNode.id, portForItem(targetNode, item)?.id, item)
      addTask(targetNode)
    }
    enqueueIfReady(entryPoint.targetNodeId)
  } else {
    // Nodes with no (non-loop-back) inbound edges can start as soon as their
    // required ports are satisfied (normally minItems 0 for such nodes).
    for (const node of nodes) {
      if ((inboundOf.get(node.id) ?? []).length > 0) continue
      for (const item of startItems) addSeedItem(node.id, portForItem(node, item)?.id, item)
      addTask(node)
      enqueueIfReady(node.id)
    }
  }

  while (queue.length > 0) {
    const nodeId = queue.shift() as string
    queued.delete(nodeId)
    const node = nodesById.get(nodeId)
    // A loop may have taken back this node's input after it was queued.
    if (node == null || executed.has(nodeId) || !isReady(nodeId)) continue
    ctx.signal?.throwIfAborted()
    const inputs = inputsOf(nodeId)

    // ---- Pre-run stop gates (M1-07) ----------------------------------
    // Manual takeover works on *any* queued node, not only ones a rule
    // marked as a gate — checked first since it's a one-off developer
    // request, ahead of the node's own always-on flags. All three share
    // `pauseForStopGate`/`resolveGate` with every other stop reason.
    let skipNodeExecution = false
    let forcedForwardEdgeId: string | undefined
    // M3-03b: set only by manual-takeover's 'human-resolved' resolution
    // below — a real, producedBy: 'human' RecordedResult standing in for
    // the node's own execution (which never happens on this path), so a
    // governanceScope: 'human' rule has something true to check and a
    // governanceScope: 'agent' rule correctly skips it.
    let humanProducedResult: RecordedResult | undefined

    if (consumeManualTakeoverRequest(runId, node)) {
      const takenOverAt = Date.now()
      const resolution = await pauseForStopGate(ctx, node.step.name, 'manual-takeover', { nodeId: node.id })
      forcedForwardEdgeId = resolution.redirectEdgeId
      if (resolution.decision === 'human-resolved') {
        // "I did this node's work myself" — same as reject's redirect
        // behavior in that the node's own execution is skipped (never
        // re-running agent logic), but instead of forwarding through a
        // developer-chosen edge, a real check result is recorded so the
        // node's own rules (branch/fallback/loop, and governanceScope) can
        // evaluate it exactly as they would any other recorded check.
        // `humanResolvedPassed` is the simplest input that satisfies a
        // RecordedResult for this: a single pass/fail the developer states
        // about their own work, defaulting to passed (true) when omitted —
        // the common "I did it, it's done" case needs no extra input at all.
        skipNodeExecution = true
        humanProducedResult = {
          kind: 'check',
          passed: resolution.humanResolvedPassed !== false,
          producedBy: 'human'
        }
        recordPersonStep(ctx.db, runId, node.step.name, node.step.type, humanProducedResult.passed, takenOverAt)
        sendToWindow(ctx.win, IPC_CHANNELS.RUN_STEP_COMPLETED, {
          runId,
          stepName: node.step.name,
          success: humanProducedResult.passed,
          doneBy: 'person'
        })
      } else if (resolution.decision === 'reject') {
        if (forcedForwardEdgeId != null) {
          // Redirect: skip running this node, forward straight to the edge instead.
          skipNodeExecution = true
        } else {
          throw new Error(`Manual takeover aborted node "${node.name}"`)
        }
      }
    } else if (node.riskyAction === true) {
      const resolution = await pauseForStopGate(ctx, node.step.name, 'risky-action', { nodeId: node.id })
      if (resolution.decision === 'reject') {
        throw new Error(`Risky action on node "${node.name}" was rejected`)
      }
    } else if (node.budgetLimitTokens != null) {
      const used = sumRunTokens(ctx.db, runId)
      if (used >= node.budgetLimitTokens) {
        const resolution = await pauseForStopGate(ctx, node.step.name, 'budget-exceeded', {
          nodeId: node.id,
          budgetLimit: node.budgetLimitTokens,
          budgetUsed: used
        })
        if (resolution.decision === 'reject') {
          throw new Error(`Budget exceeded on node "${node.name}" (${used}/${node.budgetLimitTokens} tokens)`)
        }
      }
    }

    executed.add(nodeId)

    let recorded: RecordedResult
    let error: Error | null
    let output: StepOutput
    if (skipNodeExecution) {
      // Reject+redirect never produces real work either way (see the
      // comment at `humanProducedResult`'s declaration) — 'agent' here is
      // just the type's existing default, read by nothing since this path
      // always forwards via `forcedForwardEdgeId` below, never through
      // rule evaluation.
      recorded = humanProducedResult ?? { kind: 'check', passed: true, producedBy: 'agent' }
      error = null
      output = passOn(
        inputs,
        humanProducedResult != null ? `A person did "${node.name}"` : `"${node.name}" was skipped`
      )
    } else {
      const result = await runNodeUnlessTakenOver(node, ctx, worktreePath, providerContext, inputs)
      // No rule may turn a stop into a fallback or another try.
      ctx.signal?.throwIfAborted()
      if (result == null) {
        // Back to the front of the line, where it waits for the person.
        requestManualTakeover(runId, node.step.name)
        executed.delete(nodeId)
        queued.add(nodeId)
        queue.unshift(nodeId)
        continue
      }
      ;({ recorded, error, output } = result)
      attachToTask(ctx.db, ctx.taskId, attachmentsOf(allItems(output, node), ctx.taskId))
      tickDone(ctx.db, ctx.taskId, allItems(output, node))
      // As with a grade that can't be had, the rule must not count as met.
      if (recorded.exitCode === undefined && node.rules.some((r) => r.condition?.source === 'exit-code')) {
        throw new Error(`"${node.name}" has a rule about an exit code, but it doesn't run a command.`)
      }
    }

    // M3-03b: `governanceScope` wiring — a rule scoped to 'agent' only
    // never evaluates/pauses for a node whose recorded result is
    // producedBy: 'human' (and vice versa for 'human'-only); 'both' (the
    // pre-existing default) is unconditional, unchanged from before this
    // field had any enforcement. Computed once per node from this node's
    // own recorded result and reused for every rule lookup below —
    // including judgment-call, which pauses unconditionally but only when
    // it's actually in scope for the kind of work this node's result
    // represents.
    const producedBy = recorded.producedBy ?? 'agent'
    function ruleInScope(rule: Rule): boolean {
      return rule.governanceScope === 'both' || rule.governanceScope === producedBy
    }
    const scopedRules = node.rules.filter(ruleInScope)

    // ---- Judgment-call rule (M1-07/M1-05) -----------------------------
    // A judgment-call rule always pauses for a human reviewer — it carries
    // no condition/edges of its own (see rule-authoring.ts), so approval
    // simply clears whatever was recorded and falls through to the node's
    // normal forwarding below.
    for (const judgmentCallRule of scopedRules.filter((r) => r.kind === 'judgment-call')) {
      const resolution = await pauseForStopGate(ctx, node.step.name, 'judgment-call', {
        nodeId: node.id,
        ruleId: judgmentCallRule.id,
        prompt: judgmentCallRule.text
      })
      if (resolution.decision === 'reject') {
        throw new Error(`Judgment call rejected for node "${node.name}"`)
      }
      recorded = { kind: 'check', passed: true, producedBy }
      error = null
    }

    const branchRule = scopedRules.find((r) => r.kind === 'branch')
    const fallbackRules = scopedRules.filter((r) => r.kind === 'fallback')

    // Edges a rule only fires conditionally (a fallback edge, a branch's
    // then/else edge) must never also fire as part of the node's default
    // "fan out to everything" propagation — otherwise a fallback edge would
    // run even on success. Built from `scopedRules`, not every rule on the
    // node: a rule that's out of scope for this node's producedBy never
    // claims its edge below, so that edge must stay in the default fan-out
    // instead of silently disappearing.
    const specialEdgeIds = new Set(
      scopedRules.flatMap((r) => [r.fallbackEdgeId, r.thenEdgeId, r.elseEdgeId].filter((id): id is string => id != null))
    )
    const defaultForwardEdges = (outboundOf.get(nodeId) ?? []).filter((e) => !specialEdgeIds.has(e.id))

    // Grades are only worth asking for when the step itself went well.
    if (error == null && !isRecordedFailure(recorded)) {
      const graded = await gradeForRules(node, scopedRules, ctx)
      ctx.signal?.throwIfAborted()
      if (graded != null) recorded = { ...graded, exitCode: recorded.exitCode, producedBy }
    }

    // Trying again comes first. The other rules decide once the tries are used up.
    const triesOf = (rule: Rule): number => loopIterations.get(rule.id) ?? 0
    const brokenLoops = scopedRules.filter((r) => r.kind === 'loop' && breaksRule(r, recorded))
    const loopRule = brokenLoops.find((r) => r.maxIterations != null && triesOf(r) < r.maxIterations)
    if (loopRule != null) {
      loopIterations.set(loopRule.id, triesOf(loopRule) + 1)
      const backEdge = loopRule.loopBackEdgeId != null ? edgesById.get(loopRule.loopBackEdgeId) : undefined
      if (backEdge != null) {
        resetLoop(backEdge.targetNodeId, nodeId)
        deliver(backEdge, output)
      }
      continue
    }

    let forwardEdges: Edge[]
    const broken = fallbackRules.filter((r) => breaksRule(r, recorded))

    if (broken.length > 0) {
      // Fires only on a recorded result — never an agent's unprompted claim of
      // failure. M1-06: each rule's tier governs whether the failure can be
      // bypassed. The first rule that isn't decides where the run goes.
      forwardEdges = defaultForwardEdges
      for (const rule of broken) {
        if (rule.tier === 'recommended') {
          // A recommended rule's failure never blocks forward progress.
          emitRuleWarning(
            ctx,
            node,
            `Recommended rule failed on node "${node.name}" — continuing without blocking (warning only).`
          )
          continue
        }
        if (rule.tier === 'overridable') {
          const key = gateKey(runId, node.step.name)
          pendingRuleOverrides.set(key, { db: ctx.db, runId, nodeId: node.id, ruleId: rule.id, tier: rule.tier })
          const resolution = await pauseForStopGate(ctx, node.step.name, 'rule-override', {
            nodeId: node.id,
            ruleId: rule.id,
            prompt: rule.text
          })
          pendingRuleOverrides.delete(key)
          // Bypassed — `resolveGate` already recorded the override (with its
          // required, non-empty reason) before resolving this Promise.
          if (resolution.decision === 'approve') continue
        }
        // 'locked' has no bypass path at all.
        if (rule.fallbackEdgeId == null) {
          throw error ?? new Error(`"${node.name}" broke a rule: ${rule.text ?? describeRule(rule, nodes, edges)}`)
        }
        const edge = edgesById.get(rule.fallbackEdgeId)
        forwardEdges = edge != null ? [edge] : []
        break
      }
    } else if (brokenLoops.length > 0) {
      const tries = triesOf(brokenLoops[0]) + 1
      // Iteration limit reached on an actual recorded failure (M1-07): this
      // is the stuck/retry-loop condition — pause for a human decision
      // instead of silently failing the run, through the same stop-gate
      // mechanism as everything else here.
      if (error != null || recorded.kind === 'grade') {
        const resolution = await pauseForStopGate(ctx, node.step.name, 'stuck-retry', {
          nodeId: node.id,
          consecutiveFailures: tries
        })
        if (resolution.decision === 'reject') {
          throw error ?? new Error(`"${node.name}" still broke its rule after ${tries} tries.`)
        }
      }
      forwardEdges = defaultForwardEdges
    } else if (branchRule?.condition != null) {
      const edgeId = breaksRule(branchRule, recorded) ? branchRule.thenEdgeId : branchRule.elseEdgeId
      const edge = edgeId != null ? edgesById.get(edgeId) : undefined
      if (edge == null && error != null) throw error
      forwardEdges = edge != null ? [edge] : []
    } else if (error != null) {
      // Nothing (no fallback, no loop) claimed this recorded failure.
      throw error
    } else {
      forwardEdges = defaultForwardEdges
    }

    // Manual takeover's redirect, when requested, overrides whatever the
    // node's own rules decided — "resume or redirect it for that one run."
    if (forcedForwardEdgeId != null) {
      const edge = edgesById.get(forcedForwardEdgeId)
      forwardEdges = edge != null ? [edge] : []
    }

    // Replaced on every try, so a loop's earlier tries don't count.
    if (forwardEdges.length === 0) results.set(nodeId, allItems(output, node))
    else results.delete(nodeId)
    for (const edge of forwardEdges) deliver(edge, output)
    for (const edge of outboundOf.get(nodeId) ?? []) if (!forwardEdges.includes(edge)) passBy(edge)
  }

  if (results.size > 0) return nodes.flatMap((n) => results.get(n.id) ?? [])
  // Every path ended at a step that never started, such as a join waiting for
  // a branch that wasn't taken. The result is what those steps were sent.
  return edges.flatMap((e) => (executed.has(e.targetNodeId) ? [] : (edgeItems.get(e.id) ?? [])))
}

// The runs that are working now, so that `stopRun` can reach them.
const activeRuns = new Map<string, AbortController>()

/**
 * Stops a run at the person's request: its agent or command is ended, an open
 * question is closed, and the run fails with its work so far kept. A queued run
 * just leaves the queue. Returns false if the run had already ended.
 */
export function stopRun(db: Database.Database, runId: string): boolean {
  const controller = activeRuns.get(runId)
  if (controller != null) {
    controller.abort(new Error('You stopped this run.'))
    return true
  }
  const row = db.prepare('SELECT status FROM runs WHERE id = ?').get(runId) as { status: string } | undefined
  if (row?.status !== 'queued') return false
  queuedRunLaunchParams.delete(runId)
  failQueuedRun(db, runId, 'You stopped this run before it started.')
  db.prepare('UPDATE runs SET stopped = 1 WHERE id = ?').run(runId)
  return true
}

/** Says where to find work that a run left in Git repositories inside the project, or null if it left none. */
async function describeNestedWork({ path, baseCommit }: { path: string; baseCommit: string }): Promise<string | null> {
  const repos = await findNestedWork(path, baseCommit).catch(() => [])
  if (repos.length === 0) return null
  const folders = repos.map((repo) => join(path, repo)).join(', ')
  return `This run left work in ${repos.length === 1 ? 'a Git repository' : 'Git repositories'} inside the project, which its branch can't hold. It was kept in ${folders}.`
}

export async function executePipeline(params: PipelineContext): Promise<void> {
  const controller = new AbortController()
  const itemRuns = new Set<ItemRun>()
  const ctx: PipelineContext = { ...params, signal: controller.signal, itemRuns }
  const { db, win, runId, pipelineName, config } = ctx
  activeRuns.set(runId, controller)

  // 1. Mark run as running
  db.prepare(`UPDATE runs SET status = 'running', started_at = ? WHERE id = ?`).run(
    Date.now(),
    runId
  )

  let handle: Awaited<ReturnType<typeof createWorktree>> | undefined
  let taskTitle = ''

  try {
    const pipeline = config.pipelines[pipelineName]
    if (pipeline == null) throw new Error(`Pipeline "${pipelineName}" not found in config`)
    if (ensureGraph(pipeline).nodes.length === 0) {
      throw new Error(
        `Pipeline "${pipelineName}" has no steps, so nothing was done. Add a step on the project's Pipeline page, then submit the task again.`
      )
    }

    // 2. Fetch task details for the provider context
    const taskRow = db
      .prepare('SELECT title, description, source_issue_number FROM tasks WHERE id = ?')
      .get(ctx.taskId) as { title: string; description: string | null; source_issue_number: number | null } | undefined

    taskTitle = taskRow?.title ?? ''

    // 3. Create worktree
    handle = await createWorktree({
      db: ctx.db,
      projectPath: ctx.projectPath,
      projectId: ctx.projectId,
      runId: ctx.runId,
      config: ctx.config,
      uncommitted: ctx.uncommitted
    })

    // 4. Build provider-level RunContext from worktree session
    const portAssignments = handle.session.portAssignments ?? {}
    const portEnv: Record<string, string> = {}
    for (const [name, port] of Object.entries(portAssignments)) {
      portEnv[`SHOPFLOOR_PORT_${name.toUpperCase()}`] = String(port)
    }

    const taskImages = getTaskImages(db, ctx.taskId)
    const images = (
      await Promise.all(
        taskImages.map(async (img) => {
          try {
            const data = await readFile(img.filePath)
            return { name: img.filename, mediaType: inferImageMediaType(img.filename), base64Data: data.toString('base64') }
          } catch {
            // Non-fatal — a missing/unreadable attachment just drops from context.
            return null
          }
        })
      )
    ).filter((img): img is NonNullable<typeof img> => img != null)

    const mcpServerDefinitions = config.mcp_servers

    const providerContext: ProviderRunContext = {
      taskTitle,
      taskDescription: taskRow?.description ?? '',
      runId,
      worktreePath: handle.path,
      canEdit: true,
      signal: controller.signal,
      portEnv,
      ...(images.length > 0 ? { images } : {}),
      ...(mcpServerDefinitions != null && Object.keys(mcpServerDefinitions).length > 0 ? { mcpServerDefinitions } : {})
    }

    // 5. Execute each step sequentially
    const taskItem = taskAsItem(db, ctx.taskId) ?? undefined
    const spaceUse = { used: false }
    await runGraph(pipeline, { ...ctx, taskItem, spaceUse }, handle.path, providerContext)
    await waitForItemRuns(ctx, itemRuns)
    controller.signal.throwIfAborted()
    activeRuns.delete(runId)

    // A run that did nothing must not look like finished work. If git can't
    // tell, the work is saved as usual below, which reports what is wrong.
    const nested = ctx.isEvaluation ? null : await describeNestedWork(handle)
    const noChanges = nested == null && !(await hasChanges(handle.path, handle.baseCommit).catch(() => true))

    // 6. Mark success
    db.prepare(`UPDATE runs SET status = 'success', completed_at = ?, no_changes = ? WHERE id = ?`).run(
      Date.now(),
      noChanges ? 1 : 0,
      runId
    )

    // M3-02: this run just freed a concurrency slot — start the oldest
    // queued run for the project, if any.
    startNextQueuedRunForProject(ctx)

    // M5-09 (changes-requested fix): every side effect below this point is
    // external-world/persistent and beyond the run's own transcript/metrics
    // (a real skill rewrite via the automatic trigger orchestrator, a real
    // branch push/PR) — none of it
    // must fire for a throwaway evaluation run (`ctx.isEvaluation`). Grading
    // and usage/metrics capture (what the comparison view needs) already
    // happened in `runGraph` above and are untouched by this gate.
    if (!ctx.isEvaluation) {
      // Evaluate the automatic trigger orchestrator (non-fatal)
      try {
        await maybeRunAutomaticGrading(ctx)
      } catch {
        // Non-fatal — the run itself already succeeded
      }

      // Run recommendation engine post-wave (non-fatal)
      try {
        const pipeline = ctx.config.pipelines[ctx.pipelineName]
        if (pipeline != null) {
          const recentSteps = getRecentWaveStepsForProject(db, ctx.projectId)
          const recs = getRecommendations(recentSteps, pipeline)
          const added = recs.filter((rec) => insertRecommendationIfNew(db, ctx.projectId, rec))
          if (added.length > 0) {
            sendToWindow(win, IPC_CHANNELS.RECOMMENDATIONS_READY, { projectId: ctx.projectId })
          }
        }
      } catch {
        // Non-fatal
      }

      // Check the project's code (non-fatal). A new problem on a line that an
      // earlier, merged run wrote is suggested as that run's.
      try {
        const added = await checkTechDebt(db, ctx.projectPath)
        await recordMergeAttributionSuggestions(db, ctx.projectPath, added)
      } catch {
        // Non-fatal
      }
    }

    // 7. Write branch output (non-fatal to the run, but a GitHub-specific
    // failure in 'pr' mode is surfaced distinctly rather than swallowed, so
    // the developer sees an actionable error instead of a silent fallback).
    // Gated for evaluation runs too — see the comment above this block.
    let branchUrl: string | null = null
    let prUrl: string | null = null
    let outputError: { message: string; reason: string } | null = null
    let keep: 'branch' | 'worktree' | undefined
    // With no changes there is nothing to save, and an empty branch or pull
    // request would only look like work.
    if (!ctx.isEvaluation && !noChanges) {
      try {
        if (spaceUse.used && (await hasCommitHooks(handle.path))) {
          const text = 'This project runs programs of its own when work is committed (git hooks). They did not run for this commit, because a step that used the Isolated run space could have changed them. Your own git runs them again.'
          sendToWindow(win, IPC_CHANNELS.RUN_MESSAGE, insertMessage(db, ctx.projectPath, runId, ctx.pipelineName, 'system', 'info', text))
        }
        const outputResult = await writeBranchOutput({
          db,
          projectPath: ctx.projectPath,
          runId,
          worktreePath: handle.path,
          branchName: handle.branch,
          // What a person has not committed yet must not leave their computer.
          config:
            ctx.uncommitted === true
              ? { ...config, project: { ...config.project, output: { ...config.project.output, mode: 'local' } } }
              : config,
          taskTitle,
          withoutHooks: spaceUse.used,
          sourceIssueNumber: taskRow?.source_issue_number ?? null
        })
        branchUrl = outputResult.branchUrl
        prUrl = outputResult.prUrl
        if (outputResult.unpushedWork) keep = 'branch'
      } catch (err) {
        if (err instanceof GithubOutputError) {
          // Only thrown once the branch has been pushed, so nothing is lost.
          outputError = { message: err.message, reason: err.reason }
          db.prepare('UPDATE runs SET error = ? WHERE id = ?').run(`No pull request was made. ${err.message}`, runId)
        } else {
          // Still non-fatal to the run, but its work may not be committed
          // (e.g. git has no user name, or a commit hook refused).
          keep = 'worktree'
          const cause = err instanceof Error ? err.message : String(err)
          const message = `This run's work could not be saved to a branch, so it was left in ${handle.path}. ${cause}`
          outputError = { message, reason: 'save_failed' }
          db.prepare('UPDATE runs SET error = ? WHERE id = ?').run(message, runId)
        }
      }
    }

    // The branch can't hold this work, so the folder stays.
    if (nested != null) {
      if (keep !== 'worktree') {
        keep = 'worktree'
        db.prepare('UPDATE runs SET error = ? WHERE id = ?').run(nested, runId)
      }
      outputError ??= { message: nested, reason: 'nested_repository' }
    }

    sendToWindow(win, IPC_CHANNELS.RUN_COMPLETED, { runId, branchUrl, prUrl, outputError, noChanges })

    // 8. Cleanup worktree. The run has already succeeded and handed its slot to
    // the next queued run, so a failure here must not reach the catch below:
    // that would mark this run failed and start a second queued run.
    await handle.cleanup(keep).catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error(`[shopfloor] could not clean up the worktree of run ${runId}:`, err)
    })
  } catch (err) {
    activeRuns.delete(runId)
    const stopped = controller.signal.aborted
    // Once stopped, an agent or command reports all sorts of errors.
    const cause: unknown = stopped ? controller.signal.reason : err
    let error = cause instanceof Error ? cause.message : String(cause)
    // Ends whatever else the run started, such as other per-item runs, before
    // its work is saved.
    controller.abort(err)
    if (itemRuns.size > 0) {
      let timer: NodeJS.Timeout | undefined
      const tooLong = new Promise<void>((resolve) => (timer = setTimeout(resolve, STOP_GRACE_MS)))
      await Promise.race([Promise.all([...itemRuns].map((run) => run.ended)), tooLong])
      clearTimeout(timer)
    }

    let keep: 'branch' | 'worktree' | undefined
    if (handle != null && !ctx.isEvaluation) {
      const { path: worktreePath, branch: branchName, baseCommit } = handle
      try {
        const saved = await saveUnfinishedWork({ db, runId, worktreePath, branchName, baseCommit, taskTitle })
        if (saved) keep = 'branch'
        const nested = await describeNestedWork(handle)
        if (nested != null) {
          keep = 'worktree'
          error = `${error} ${nested}`
        }
      } catch {
        // E.g. git has no user name. The files are still there.
        keep = 'worktree'
        error = `${error} Its unfinished work was left in ${worktreePath}.`
      }
    }

    db.prepare(
      `UPDATE runs SET status = 'failed', error = ?, completed_at = ?, stopped = ? WHERE id = ?`
    ).run(error, Date.now(), stopped ? 1 : 0, runId)
    sendToWindow(win, IPC_CHANNELS.RUN_FAILED, { runId, error, stopped })

    // M3-02: this run just freed a concurrency slot too — a failed run must
    // free its slot exactly like a successful one.
    startNextQueuedRunForProject(ctx)

    if (handle) {
      await handle.cleanup(keep).catch(() => {
        // Suppress cleanup errors — the run is already marked failed
      })
    }
  }
}

export interface SubmitRunParams {
  db: Database.Database
  globalDb: Database.Database
  win: BrowserWindow
  projectId: string
  projectPath: string
  taskId: string
  config: ShopfloorConfig
  pipelineName: string
  entryPointId?: string
  // See `PipelineContext.inputItems`. Stored on the run row like `modelOverride`.
  inputItems?: PortItem[]
  /** See `StoredLaunchParams`. */
  startChain?: string[]
  uncommitted?: boolean
  // M5-07: see `PipelineContext.modelOverride` — threaded straight through
  // into the `PipelineContext` built for this run (both the immediate-start
  // path and the queued/deferred-start path below). Stored on the run row
  // (`runs.launch_params`) only so a queued run survives a restart; the
  // pipeline's own config is never changed.
  modelOverride?: string
  // M5-09 (changes-requested fix): see `PipelineContext.isEvaluation` —
  // threaded the same way as `modelOverride` above, through both the
  // immediate-start and queued/deferred-start paths.
  isEvaluation?: boolean
  /** What started the run, in words, when no person did. */
  startedBy?: string
  /** The run with a low grade that this one tries again. */
  retryOf?: string
}

// M3-02: a queued run's full launch params, kept in-process until a freed
// slot starts it — same in-memory-map idiom as `pendingGates` et al.
// elsewhere in this file. After a restart, `run-recovery.ts` refills this map
// from the run rows (`runs.pipeline_name` + `runs.launch_params`) through
// `restoreQueuedRun` below.
const queuedRunLaunchParams = new Map<string, SubmitRunParams>()

/** Makes a queued run from an earlier session startable again (see `run-recovery.ts`). */
export function restoreQueuedRun(runId: string, params: SubmitRunParams): void {
  queuedRunLaunchParams.set(runId, params)
}

/** Starts queued runs, oldest first, until the project's run limit is reached. */
export function startQueuedRunsUpToLimit(db: Database.Database, projectId: string): void {
  const limit = getRunLimit(db)
  while (countActiveRunsForProject(db, projectId) < limit) {
    if (!startNextQueuedRunForProject({ db, projectId })) return
  }
}

/**
 * Starts the oldest queued run for `ctx`'s project, if any — called once a
 * run reaches a terminal state (success or failed), freeing its concurrency
 * slot. The queued run's own params (captured at its original `submitRun`
 * call) are what actually start it; this never re-derives them from `ctx`.
 * Returns whether a run was started.
 */
function startNextQueuedRunForProject(ctx: Pick<PipelineContext, 'db' | 'projectId'>): boolean {
  const next = getOldestQueuedRunForProject(ctx.db, ctx.projectId)
  if (next == null) return false

  const launchParams = queuedRunLaunchParams.get(next.runId)
  queuedRunLaunchParams.delete(next.runId)
  if (launchParams == null) {
    // Defensive only — startup recovery either restores or fails every
    // queued row it can reach, so this means a project that wasn't reachable
    // then (e.g. its drive was disconnected). The next launch recovers it.
    // Don't throw: the run that just finished must not fail because of this.
    return false
  }

  ctx.db.prepare(`UPDATE runs SET status = 'pending' WHERE id = ?`).run(next.runId)
  void executePipeline({
    db: launchParams.db,
    globalDb: launchParams.globalDb,
    win: launchParams.win,
    projectId: launchParams.projectId,
    projectPath: launchParams.projectPath,
    taskId: launchParams.taskId,
    runId: next.runId,
    config: launchParams.config,
    pipelineName: launchParams.pipelineName,
    entryPointId: launchParams.entryPointId,
    inputItems: launchParams.inputItems,
    startChain: launchParams.startChain,
    uncommitted: launchParams.uncommitted,
    modelOverride: launchParams.modelOverride,
    isEvaluation: launchParams.isEvaluation
  })
  return true
}

// Re-queues a task through the same path runs:submit uses — shared by the IPC
// handler and the trigger orchestrator's `retry_task` action.
//
// M3-02: enforces the project's run-limit (`getRunLimit`) against how many of
// its runs are currently occupying a slot (`countActiveRunsForProject` —
// 'pending'/'running', not 'queued' or terminal). At or over the limit, the
// run is inserted as `'queued'` instead of started — `startNextQueuedRunForProject`
// (called from `executePipeline` on every terminal transition) is what
// eventually starts it.
export async function submitRun(params: SubmitRunParams): Promise<{ runId: string }> {
  const runId = crypto.randomUUID()
  // Always written, even when empty: a null marks a run submitted before this
  // was stored, whose original options are unknown (see run-recovery.ts).
  const stored: StoredLaunchParams = {
    entryPointId: params.entryPointId,
    modelOverride: params.modelOverride,
    inputItems: params.inputItems,
    startChain: params.startChain,
    uncommitted: params.uncommitted,
    retryOf: params.retryOf
  }
  const launchParamsJson = JSON.stringify(stored)

  const limit = getRunLimit(params.db)
  const activeCount = countActiveRunsForProject(params.db, params.projectId)
  if (activeCount >= limit) {
    params.db
      .prepare("INSERT INTO runs (id, task_id, status, pipeline_name, launch_params, started_by) VALUES (?, ?, 'queued', ?, ?, ?)")
      .run(runId, params.taskId, params.pipelineName, launchParamsJson, params.startedBy ?? null)
    queuedRunLaunchParams.set(runId, params)
    return { runId }
  }

  params.db
    .prepare("INSERT INTO runs (id, task_id, status, pipeline_name, launch_params, started_by) VALUES (?, ?, 'pending', ?, ?, ?)")
    .run(runId, params.taskId, params.pipelineName, launchParamsJson, params.startedBy ?? null)
  void executePipeline({
    db: params.db,
    globalDb: params.globalDb,
    win: params.win,
    projectId: params.projectId,
    projectPath: params.projectPath,
    taskId: params.taskId,
    runId,
    config: params.config,
    pipelineName: params.pipelineName,
    entryPointId: params.entryPointId,
    inputItems: params.inputItems,
    startChain: params.startChain,
    uncommitted: params.uncommitted,
    modelOverride: params.modelOverride,
    isEvaluation: params.isEvaluation
  })
  return { runId }
}

function launchParamsOf(db: Database.Database, runId: string): StoredLaunchParams {
  const json = db.prepare('SELECT launch_params FROM runs WHERE id = ?').pluck().get(runId) as string | null | undefined
  return json == null ? {} : (JSON.parse(json) as StoredLaunchParams)
}

/** Starts the task of a finished run once more, the way that run was started, with the project's pipelines and skills of now. */
export async function tryAgain(
  where: Pick<SubmitRunParams, 'db' | 'globalDb' | 'win' | 'projectId' | 'projectPath'>,
  runId: string
): Promise<{ runId: string }> {
  const run = where.db.prepare('SELECT task_id, pipeline_name FROM runs WHERE id = ?').get(runId) as
    | { task_id: string; pipeline_name: string | null }
    | undefined
  if (run == null) throw new Error('The run to try again is gone.')
  const pipelineName = run.pipeline_name ?? 'default'
  const { config, errors } = parseShopfloorYaml(readFileSync(join(where.projectPath, 'shopfloor.yaml'), 'utf8'), pipelineName)
  if (config == null || errors.length > 0) throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
  if (!Object.hasOwn(config.pipelines, pipelineName)) throw new Error(`This project has no pipeline named "${pipelineName}".`)
  return submitRun({
    ...launchParamsOf(where.db, runId),
    ...where,
    taskId: run.task_id,
    config,
    pipelineName,
    startedBy: 'a low grade on the try before',
    retryOf: runId
  })
}

// Evaluates the automatic (non-manual) trigger orchestrator after a
// successful run and, if due, grades the run and dispatches each triggered
// dimension's on_trigger actions. Non-fatal — the run itself already
// succeeded regardless of what happens here.
async function maybeRunAutomaticGrading(ctx: PipelineContext): Promise<void> {
  const { db, win, config, projectId, projectPath, runId, taskId } = ctx
  const state = recordRunCompleted(db, projectId)
  const now = Date.now()
  // A second try is always graded: that shows whether the new skill helped.
  const isSecondTry = launchParamsOf(db, runId).retryOf != null
  if (!isSecondTry && !shouldAutoTrigger(config.improvement_loop.triggers, state, now)) return

  const dimensions = config.improvement_loop.dimensions
  const dimensionNames = dimensions.map((d) => d.name)
  const model = config.pipelines[ctx.pipelineName]?.steps.find(
    (s) => s.type === 'invoke-model'
  ) as { model?: string } | undefined
  if (model?.model == null) return

  const transcript = buildTranscript(db, runId)
  const grades = await gradeRun(transcript, dimensionNames, model.model)
  saveGradeResults(db, runId, grades)
  recordAutoGrade(db, projectId, now)

  await dispatchTriggerActions(
    {
      db,
      win,
      projectId,
      projectPath,
      runId,
      taskId,
      model: model.model,
      config,
      isSecondTry,
      tryAgain: () => tryAgain({ db, globalDb: ctx.globalDb, win, projectId, projectPath }, runId)
    },
    dimensions,
    grades
  )
}

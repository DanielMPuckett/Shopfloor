// Shared pipeline types — used by both main process and renderer

export interface ShopfloorConfig {
  version: 1
  project: {
    name: string
    max_worktrees: number
    output: {
      mode: 'pr' | 'branch' | 'local'
    }
  }
  agents?: CustomAgent[]
  pipelines: {
    default: Pipeline
    [key: string]: Pipeline
  }
  environment: {
    ports: Array<{ name: string }>
    setup?: { unix?: string; windows?: string }
    teardown?: { unix?: string; windows?: string }
    // M4-01: long-running dev-server launch command, distinct from the
    // one-shot setup/teardown scripts above. Not wired into
    // createWorktree's env-building step by this ticket — see
    // src/main/worktree/env-conventions.ts for why, and M4-06 for the
    // actual spawn/stop lifecycle that consumes it.
    start?: { unix?: string; windows?: string }
  }
  improvement_loop: {
    dimensions: ImprovementDimension[]
    triggers: {
      after_every?: boolean
      every_n?: number
      schedule?: string | null
      manual?: boolean
      backoff?: { min_interval_minutes: number }
    }
  }
  integrations?: {
    github?: { repo: string | null }
    linear?: { team_id: string | null }
  }
  // Connection details for MCP servers a step's `mcp_servers: string[]` can
  // name. Keyed by the same names used there and in the in-process McpTool
  // registry — this is the subset of that information an external CLI
  // (Codex, Grok Build) needs to spawn the server itself, since those CLIs run
  // their own agentic tool-calling loop rather than going through Shopfloor's.
  mcp_servers?: Record<string, McpServerDefinition>
}

export interface McpServerDefinition {
  command: string
  args?: string[]
  /** Only for Shopfloor's own server. A project's servers get the app's environment. */
  env?: Record<string, string>
}

export interface Pipeline {
  steps: PipelineStep[]
  // Graph model (Milestone 1) — optional, additive. A pipeline that has been
  // migrated to (or authored as) a graph carries these fields alongside
  // `steps`; existing consumers that only read `steps` are unaffected.
  // `migratePipelineToGraph` (src/shared/pipeline-graph.ts) is the pure
  // function that derives these from `steps` with no field loss.
  nodes?: GraphNode[]
  edges?: Edge[]
  entryPoints?: EntryPoint[]
}

// ---------------------------------------------------------------------------
// Graph model (Milestone 1) — nodes with typed multi-item ports, edges,
// per-node rules (branch/loop/fallback), and entry points. Built on top of
// the flat step types above: a graph node wraps one `PipelineStep` (its
// "kind"); the step's own fields are untouched.
// ---------------------------------------------------------------------------

// Built-in port types, plus any user-defined string (e.g. a custom item
// kind the developer names). 'any' is a wildcard that is compatible with
// every other type — used for the single generic port a migrated flat step
// gets, so old pipelines keep working without the developer typing ports.
export type PortType = 'text' | 'image' | 'pr' | 'agent-output' | 'any' | (string & {})

export interface Port {
  id: string
  type: PortType
  // Minimum/maximum number of items this port must/can hold before a node
  // depending on it is considered satisfied. `maxItems: null` means
  // unbounded. Defaults applied by `migratePipelineToGraph`: minItems 1,
  // maxItems null for a normal port; a graph's very first node may have
  // minItems 0 since nothing upstream ever feeds it.
  minItems: number
  maxItems: number | null
  // When true, this single port may hold several items of different types
  // together (e.g. a GitHub issue + a screenshot + the user's initial
  // prompt, delivered as one bundle). When false, all items on the port
  // must share `type`.
  allowsMixedTypes: boolean
}

export interface GraphNode {
  id: string
  name: string
  step: PipelineStep
  inputPorts: Port[]
  outputPorts: Port[]
  rules: Rule[]
  // M1-07 stop-gate mechanism, per-node flags (not rules — no condition to
  // evaluate, just a trigger). `riskyAction` always pauses before the node
  // runs; deciding *which* real actions are risky is a later ticket, this is
  // just the marker. `budgetLimitTokens` pauses before the node runs once
  // the run's total token usage so far (input+output across its wave_steps)
  // reaches the limit.
  riskyAction?: boolean
  budgetLimitTokens?: number
}

export interface Edge {
  id: string
  sourceNodeId: string
  sourcePortId: string
  targetNodeId: string
  targetPortId: string
}

export type EntryPointKind = 'manual' | 'pipeline' | 'event' | 'schedule'

// One thing passed from step to step. `value` is plain JSON, because commands
// receive and return items as JSON files and queued runs store them (ADR-015).
export interface PortItem {
  type: PortType
  value: unknown
  /** The version of the type's format (item-types.ts). Version 1 when left out. */
  version?: number
}

export interface EntryPoint {
  id: string
  kind: EntryPointKind
  // Which node this entry point feeds when the pipeline is started from it.
  targetNodeId: string
  // Which of that node's input ports receives `defaultInputItems`. Defaults
  // to the node's first input port when omitted.
  targetPortId?: string
  defaultInputItems?: PortItem[]
  // What a run that starts by itself should do. The name of the pipeline when omitted.
  task?: string
  // For kind 'schedule': a cron expression with five fields, and the time zone
  // it counts in. Without one, it follows the computer.
  schedule?: string
  timeZone?: string
  // For kind 'event': what happens in the project to start the pipeline.
  event?: 'commit' | 'file' | 'run'
  // For a changed file: patterns such as "src/**/*.ts", separated by commas.
  files?: string
  // For a finished run: of which pipeline, and how it ended. Any other
  // pipeline, and either way, when omitted.
  pipeline?: string
  result?: 'success' | 'failed'
}

// 'judgment-call' (M1-05): the developer's plain-English sentence couldn't be
// turned into an automated check — the rule carries this kind instead of a
// fabricated condition, as an explicit marker that a human reviewer must
// judge it. No condition/edges are required for this kind (see
// `validateRule` in pipeline-graph.ts); M1-07 builds the actual pause/resume
// node that acts on it.
export type RuleKind = 'branch' | 'loop' | 'fallback' | 'judgment-call'
export type RuleTier = 'locked' | 'overridable' | 'recommended'
// Whether a rule governs agent-authored changes, the developer's own edits,
// or both. Per the Milestone 1 spec (open decision #6), defaults to 'both'
// until the developer configures otherwise.
export type RuleGovernanceScope = 'agent' | 'human' | 'both'

// A condition a rule evaluates — reads only recorded results (a grade, an
// exit code, a pass/fail check) produced by the node's own run. Deliberately
// cannot reference an agent's own claim about what it did.
export interface RuleCondition {
  source: 'grade' | 'exit-code' | 'check'
  // 'grade' source
  dimension?: string
  threshold?: string
  // 'exit-code' source: the code that meets the rule. Any other breaks it.
  expectedExitCode?: number
  // 'check' source
  // (the check's pass/fail is read from the node's recorded run result;
  // no extra fields needed beyond `source`)
}

export interface Rule {
  id: string
  /** The rule in the person's own words. Agents are told it, and reviewers see it. */
  text?: string
  kind: RuleKind
  tier: RuleTier
  governanceScope: RuleGovernanceScope
  condition?: RuleCondition
  // 'branch': which outbound edge fires depending on the condition.
  thenEdgeId?: string
  elseEdgeId?: string
  // 'loop': edge back to an earlier node, and the mandatory iteration cap.
  // A loop rule with no limit must be rejected at authoring time — see
  // `validateRule` in pipeline-graph.ts.
  loopBackEdgeId?: string
  maxIterations?: number
  // 'fallback': edge to take only on a recorded failure (run error or
  // failed check) — never on an agent's unprompted claim of failure. Without
  // an edge, the failure stops the run.
  fallbackEdgeId?: string
}

// ---------------------------------------------------------------------------
// Plain-English rule authoring (M1-05) — what `rules:draft-from-text` makes of
// a sentence. Its check maps 1:1 onto `Rule`'s own fields. The rule editor
// turns it into a rule and its connection (src/shared/pipeline-rules.ts).
// ---------------------------------------------------------------------------

export interface DraftCheck {
  kind: RuleKind
  tier: RuleTier
  governanceScope: RuleGovernanceScope
  condition: RuleCondition
}

export interface RuleDraft {
  /** The plain-English sentence itself. */
  instructionText: string
  /** A concrete enforced check, or null when none could be derived (routes to judgment call). */
  check: DraftCheck | null
  /** Why the classifier decided what it did — shown to the developer, never a black box. */
  reasoning: string
}

export type PipelineStep =
  | InvokeModelStep
  | RunShellStep
  | RunTestsStep
  | HumanGateStep
  | IfGradeBelowStep
  | CustomStep
  | HandoffStep
  | PerItemStep
  | UnknownStep

/** A library item an agent step uses, by name, so that shopfloor.yaml stays readable. */
export interface StepLibraryItem {
  kind: 'persona' | 'prompt' | 'skill'
  name: string
}

export interface InvokeModelStep {
  type: 'invoke-model'
  name: string
  model: string
  system_prompt?: string
  continue_on_error?: boolean
  cache_output?: boolean
  // MCP server names (e.g. "playwright") whose tools are made available to the
  // model for this step. Only invoke-model steps support tool attachment —
  // custom/human-gate/if-grade-below steps deliberately do not.
  mcp_servers?: string[]
  // The actions of Shopfloor's own tools it may use, each as `tool/action`. It can't use any other.
  tools?: string[]
  // Its commands run in the Isolated run space, with the project's limits (`run_space` of the project).
  run_space?: boolean
  // The agent gets the project's copies of these (src/main/library/step-library.ts).
  library?: StepLibraryItem[]
  // M2-09: marks this step as a "planner" whose raw output is parsed as
  // structured JSON (the same "ask for bare JSON, strip markdown fences,
  // JSON.parse, decode defensively" convention `pipeline-generator.ts`'s
  // `generatePipelineFromDescription` already established for a
  // structured-JSON-response provider call — reused here, not reinvented)
  // into a `PlannerOutput`: a named task list whose each task's
  // `dependsOn: string[]` references other task names in the same list,
  // never inferred from free text. A `per-item` node elsewhere in the same
  // pipeline can read this step's validated output by name
  // (`PerItemStep.plannerStepName`) to govern both how many sub-pipeline
  // runs it dispatches and the order they start in (see runner.ts's
  // `dispatchPlannerOrderedRuns`). Whether a malformed/missing structured
  // output blocks the run is governed by this node's own rules — see
  // `PerItemStep.plannerStepName`'s doc comment for why no new `RuleKind`
  // was needed for this.
  plannerOutput?: boolean
}

// M2-09: a planner step's structured dependency output. `dependsOn` names
// other tasks in the same `tasks` list by their `name` field — a reference,
// never a substring/keyword scan over free text. See `validatePlannerOutput`
// in pipeline-graph.ts for the shape checks (unique names, dependsOn targets
// exist, no cycle) and runner.ts's `tryStorePlannerOutput`/
// `dispatchPlannerOrderedRuns` for how a planner step produces/consumes this.
export interface PlannerTask {
  name: string
  dependsOn: string[]
}

export interface PlannerOutput {
  tasks: PlannerTask[]
}

export interface RunShellStep {
  type: 'run-shell'
  name: string
  command: string
  /** The command runs in the Isolated run space, with the project's limits. */
  run_space?: boolean
  /** Secrets of the vault that its command gets: the variable, and the name of the secret. */
  secrets?: Record<string, string>
  continue_on_error?: boolean
  // M3-02: file paths (relative to the run's worktree) this step is
  // expected to write to. There's no real filesystem-write interception in
  // this app today — this is the developer's own declaration, the only way
  // the file-overlap auto-pause (runner.ts) can know what a step is "about
  // to touch" before an arbitrary shell command actually runs. Snake-cased
  // (not `touchesFiles`) to match every other step-level YAML field here
  // (`continue_on_error`, `mcp_servers`, ...) — ast-service.ts round-trips a
  // step's own field names directly into YAML keys with no case conversion,
  // so a camelCase field would silently fail to round-trip.
  touches_files?: string[]
}

export interface RunTestsStep {
  type: 'run-tests'
  name: string
  command?: string
  /** The command runs in the Isolated run space, with the project's limits. */
  run_space?: boolean
  /** Secrets of the vault that its command gets: the variable, and the name of the secret. */
  secrets?: Record<string, string>
  continue_on_error?: boolean
}

export interface HumanGateStep {
  type: 'human-gate'
  name: string
  prompt?: string
  approve_label?: string
  reject_label?: string
  continue_on_error?: boolean
}

export interface IfGradeBelowStep {
  type: 'if-grade-below'
  name: string
  dimension: string
  threshold: string
  then_pipeline?: string
  else_pipeline?: string
}

// Receives and returns items as JSON files named by SHOPFLOOR_INPUT_ITEMS_PATH
// and SHOPFLOOR_OUTPUT_ITEMS_PATH; see docs/ARCHITECTURE.md 6.2.
export interface CustomStep {
  type: 'custom'
  name: string
  exec: string
  inputs?: string[]
  outputs?: string[]
  timeout?: number
  /** Secrets of the vault that its command gets: the variable, and the name of the secret. */
  secrets?: Record<string, string>
  continue_on_error?: boolean
  // M3-02 — see RunShellStep.touches_files above for why this is a
  // developer declaration (and snake_cased) rather than real write
  // interception.
  touches_files?: string[]
}

// M1-08: hands a run off to another pipeline — same project or a different
// one — as its own fresh run (own run id, own task row), not a nested
// branch-pipeline call like `if-grade-below` (see runner.ts's
// `startHandoffRun`). The receiving project's own shopfloor.yaml/rules
// govern the handed-off run; the sender's config is never carried across.
export interface HandoffStep {
  type: 'handoff'
  name: string
  targetPipelineName: string
  // Omit for a same-project handoff (hands off to another pipeline in this
  // same shopfloor.yaml).
  targetProjectPath?: string
  // Which entry point the new run starts from; omit to use the target
  // pipeline's default (no-inbound-edge) seeding.
  targetEntryPointId?: string
  // When true, pauses (through the same stop-gate mechanism as human-gate)
  // before the second pipeline starts; when false/omitted it starts
  // automatically.
  humanStop?: boolean
  continue_on_error?: boolean
}

// M2-08: runs its attached sub-pipeline (a named pipeline in this same
// config, same convention as `IfGradeBelowStep.then_pipeline`/`else_pipeline`
// — not a different-project handoff like `HandoffStep`) once per item
// delivered to the node's input port(s), and gives each run its own item — see
// the 'per-item' branch of runner.ts's `executeStep`. Its output is the results
// of all runs, in item order; without `waitForAll`, the items it received.
//
// `waitForAll: true` builds on the graph executor's own join semantics ("a node with several inbound edges waits for every one of
// them") applied across per-item sub-pipeline runs instead of across edges:
// this node's own output only fires once every dispatched run has completed.
//
// `waitForAll: false` fires this node's own output immediately after
// dispatching every per-item run, without waiting for any of them to
// finish (the pipeline run itself does wait for them before it ends) — documented explicitly (not "doesn't crash" ambiguous) because the
// ticket calls out that the non-waiting behavior must be a deliberate,
// stated choice. This mirrors the existing fire-and-forget idiom
// `startHandoffRun`/`submitRun` already use elsewhere in runner.ts for
// "start other work and move on" rather than inventing a second idiom for
// the same idea (fire-on-first-completion was the other option considered;
// rejected because "first" is non-deterministic across concurrent runs and
// would make behavior flaky under test).
export interface PerItemStep {
  type: 'per-item'
  name: string
  subPipelineName: string
  waitForAll: boolean
  continue_on_error?: boolean
  // M2-09: the name of an earlier `invoke-model` step in this same pipeline
  // whose `plannerOutput: true` structured task list governs this node's
  // dispatch — one sub-pipeline run per task, started only once every task it
  // `dependsOn` has completed (see runner.ts's `dispatchPlannerOrderedRuns`),
  // instead of the flat "one run per raw port item, no ordering" dispatch
  // below. Omitted, or the named step's output never validated (no rule
  // attached, or the rule didn't block it) — falls back to that flat
  // dispatch unchanged, exactly as before this field existed. No keyword/
  // text scanning is ever involved in picking up this reference: it's a
  // plain step-name lookup, the same mechanism `IfGradeBelowStep.dimension`/
  // `then_pipeline` already use to name another part of the config by field.
  plannerStepName?: string
}

export interface UnknownStep {
  type: string
  name: string
  [key: string]: unknown
}

export interface CustomAgent {
  name: string
  model: string
  system_prompt?: string
  phases?: string[]
}

export interface ImprovementDimension {
  name: string
  trigger_rewrite_below?: string
  on_trigger?: string[]
}

// Pipeline AST — the serializable view the pipeline builder works with
export interface PipelineAST {
  projectName: string
  pipelines: Record<string, PipelineData>
  activePipeline: string
  /** The project's tool servers. Changed on their own (AstService.setToolServer), not with the pipelines. */
  mcpServers?: Record<string, McpServerDefinition>
}

export interface PipelineData {
  steps: PipelineStep[]
  nodes?: GraphNode[]
  edges?: Edge[]
  entryPoints?: EntryPoint[]
}

export interface PipelineConflict {
  disk: PipelineAST
  ui: PipelineAST
}

/** What came of saving `shopfloor.yaml` as text. */
export type SaveSourceResult = { ok: true } | { ok: false; message: string; line?: number }

export interface ParseError {
  line: number
  column: number
  message: string
  field?: string
}

export interface ParseResult {
  config: ShopfloorConfig | null
  errors: ParseError[]
}

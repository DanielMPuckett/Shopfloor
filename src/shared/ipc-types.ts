// Shared IPC types — used by both main process and renderer via preload bridge

import type { FieldValue, TaskLink } from './board'
import type { PipelineData, PortItem } from './pipeline-types'
import type { AttachedFrom } from './item-types'
import type { ToolResult } from './tools'

export interface Project {
  id: string
  name: string
  path: string
  createdAt: number
  updatedAt: number
}

/** The columns of the board. */

/** Something that must be true before a task is done. */
export interface DoneWhen {
  text: string
  done?: boolean
}

export interface TaskChanges {
  title?: string
  description?: string
  /** Not the one for a run that started: only a run puts a task there. */
  stage?: string
  /** Puts it in a stage for done work, whatever `openChecks` says. */
  anyway?: boolean
  doneWhen?: DoneWhen[]
  /** By the id of the field. Null takes the value away. */
  fields?: Record<string, FieldValue | null>
}

export interface Task {
  id: string
  projectId: string
  title: string
  description: string
  /** Taken from its latest run (src/main/tasks/task-status.ts). */
  status: 'waiting' | 'running' | 'needs-you' | 'done' | 'failed' | 'stopped'
  /** The id of its stage on the board: from its latest run, or where a person put it since. */
  stage: string
  /** Whether it ever had a run. */
  started: boolean
  /** Its latest run did every step but left the project as it was. */
  noChanges: boolean
  createdAt: number
  updatedAt: number
  sourceIssueNumber: number | null
  sourceIssueUrl: string | null
  /** The task with the lowest comes first. */
  position?: number
  sprintId?: string
  doneWhen?: DoneWhen[]
  /** Why it isn't done yet, each to follow "because". A run that passes doesn't get it to Done either. */
  openChecks?: string[]
  /** Its connections with other tasks, when it has any. */
  links?: TaskLink[]
  /** By the id of the field, when it has any. */
  fields?: Record<string, FieldValue>
  /** What tools attached to it. */
  items?: AttachedItem[]
}

/** How far the person is in the lesson of a tool. */
export interface ToolLessonProgress {
  lessonId: string
  stepsDone: number
  finishedAt: number | null
}

/** An item attached to a task, without its content. */
export interface AttachedItem {
  id: string
  name: string
  type: string
  from: AttachedFrom
}

/** Which item to attach: a copy of one that is attached to another task, or one straight from a tool. */
export type ItemToAttach = { taskId: string; itemId: string } | { name: string; item: PortItem; from: AttachedFrom }

export interface AttachItemInput {
  projectId: string
  /** The task to attach it to. Without it, a new task is made and named after the item. */
  toTaskId?: string
  what: ItemToAttach
}

/** An item with its content, as a tool opens it. */
export interface OpenedItem {
  name: string
  item: PortItem
  /** Left out for the task itself. */
  from?: AttachedFrom
  /** The task it is attached to, or that it is. */
  task?: { id: string; title: string }
}

export interface GithubIssueSummary {
  number: number
  title: string
  body: string
  url: string
  labels: string[]
}

export interface GithubIssueFilter {
  text?: string
  label?: string
}

// How much Shopfloor explains itself to the developer — asked once, during the
// first add-project flow (ProjectSetupWizard step 1), stored globally (a
// property of the developer, not of any one project). See M2-05.
export type ExperienceLevel = 'new' | 'familiar' | 'regular'

export interface UpdateCheckResult {
  available: boolean
  currentVersion: string
  latestVersion: string
}

export interface TaskImage {
  id: string
  taskId: string
  filename: string
  filePath: string
  createdAt: number
}

export interface DimensionGrade {
  dimension: string
  grade: string
  rationale: string
}

export interface LatestGradeResult {
  runId: string
  grades: DimensionGrade[]
}

export interface GradeHistoryPoint {
  runId: string
  grade: string
  createdAt: number
  // Post-milestone-5 rule-override display ticket: how many rule-override
  // events were recorded against this point's run — enriched only by
  // `GRADING_GET_HISTORY`'s handler (see handlers.ts), never by
  // `grading-engine.ts`'s own `getGradeHistory`, which has no knowledge of
  // overrides. Optional so every other producer/consumer of this shape is
  // unaffected.
  overrideCount?: number
}

export interface DimensionGradeHistory {
  dimension: string
  points: GradeHistoryPoint[]
}

export interface ImprovementNotification {
  id: string
  runId: string
  dimension: string
  grade: string
  suggestedAction: string
  createdAt: number
}

export interface Run {
  id: string
  taskId: string
  // 'queued' (M3-02): over the project's run-limit at submit time — sits
  // here until a freed slot auto-starts it (see run-concurrency-service.ts).
  status: 'pending' | 'running' | 'queued' | 'success' | 'failed'
  branchName: string | null
  branchUrl: string | null
  startedAt: number | null
  completedAt: number | null
  error: string | null
  /** The run finished, but left the project exactly as it was. */
  noChanges: boolean
  /** A person stopped the run, so its `failed` status is not a fault. */
  stopped: boolean
  /** Null for runs from before this was recorded. */
  pipelineName: string | null
  /** What started the run, in words. Null when a person did. */
  startedBy: string | null
}

/** A start that needs no person, once someone turned it on. */
export interface AutomaticStart {
  pipelineName: string
  entryPointId: string
  /** The latest start that passed while Shopfloor couldn't run it. */
  missedAt: number | null
  missedCount: number
  /** Why the last start failed. */
  problem: string | null
}

/** Which start is meant, in the calls about automatic starts. */
export interface AutomaticStartRef {
  projectId: string
  pipelineName: string
  entryPointId: string
}

/** A run with the name of its task, for showing it away from the task. */
export interface RunWithTitle extends Run {
  taskTitle: string
}

/** A file that differs between a run's branch and the project. */
export interface RunFile {
  path: string
  change: 'added' | 'changed' | 'deleted'
  /** The file exists on the branch, but has nothing in it. */
  empty: boolean
}

export interface AgentMessage {
  id: string
  runId: string
  stepName: string
  role: 'assistant' | 'tool' | 'system'
  type: 'token' | 'shell-stdout' | 'shell-stderr' | 'error' | 'info' | 'tool-call' | 'tool-result'
  content: string
  timestamp: number
  images?: Array<{ name: string; filePath: string }>
}

export interface GateDecisionPayload {
  runId: string
  stepName: string
  // M3-03b: 'human-resolved' is a third 'manual-takeover'-only resolution —
  // "I did this node's work myself" — alongside the existing approve/
  // reject(+redirect). See GateResolutionExtra's own doc comment in
  // runner.ts for what it does to the node's recorded result.
  decision: 'approve' | 'reject' | 'human-resolved'
  // 'rule-override' gates only: required, non-empty, to bypass an
  // overridable rule — validated server-side (see resolveGate in runner.ts).
  reason?: string
  // 'manual-takeover' gates only: forces the node to forward through this
  // edge instead of its normal rule-based routing once resolved.
  redirectEdgeId?: string
  // 'manual-takeover' gates resolved 'human-resolved' only: whether the
  // developer's own work on this node should be recorded as passing the
  // node's check — defaults to true (passed) when omitted, the simplest
  // input for the common "I did it, it's done" case.
  humanResolvedPassed?: boolean
}

// M1-07: every stop point a run can pause at shares this one pause/resume
// mechanism (`pendingGates`/`resolveGate` in runner.ts) — `kind` says why
// this particular pause happened, not which plumbing it goes through.
export type StopGateKind =
  | 'human-gate'
  | 'judgment-call'
  | 'rule-override'
  | 'budget-exceeded'
  | 'stuck-retry'
  | 'risky-action'
  | 'manual-takeover'
  | 'handoff-stop'
  // M3-02: a step about to write a file an in-flight *other* run already
  // touched (per `run_file_touches`) pauses here instead of writing — the
  // same stop-gate mechanism as every other pause, not a new parallel path.
  | 'file-overlap'
  // An agent, or a tool's own step, wants to use an action that a person has to allow.
  | 'tool-approval'
  // A step names a secret for the first time, or since its command changed.
  | 'secret-use'
  // Goes on by itself once the vault is open.
  | 'vault-locked'

export interface RunGatePendingPayload {
  runId: string
  stepName: string
  kind: StopGateKind
  prompt?: string
  approveLabel?: string
  rejectLabel?: string
  nodeId?: string
  ruleId?: string
  budgetLimit?: number
  budgetUsed?: number
  consecutiveFailures?: number
  // 'file-overlap' gates only.
  filePath?: string
}

// M3-07b: a persisted record of a run pausing at a stop gate (`run_pauses`
// table, written/read by `run-concurrency-service.ts`) — the durable
// counterpart to the in-memory `RunGatePendingPayload` event above, so a
// paused run still shows up (e.g. on the Hub) after an app restart, when
// nothing is listening for `RUN_GATE_PENDING` anymore.
export interface RunPause {
  id: string
  runId: string
  stepName: string
  gateKind: StopGateKind
  /** Opaque JSON blob — whatever extra payload the pause was raised with
   *  (e.g. `filePath` for 'file-overlap', `nodeId` for 'manual-takeover').
   *  Callers that need the parsed shape are responsible for `JSON.parse`ing
   *  this themselves. */
  contextJson: string
  createdAt: number
  /** `null` while the pause is still active. */
  resolvedAt: number | null
}

// M4-04: an interactive PTY session for the human developer's own in-app
// terminal. Each terminal the developer opens
// is its own independent PTY (`src/main/terminal/interactive-session.ts`) —
// no shared session, ever, so closing one never touches another's process.
export interface TerminalOpenParams {
  /** Worktree path for a run-scoped terminal, or the project's main checkout
   *  path for one opened from project nav — the caller decides which. */
  cwd: string
  cols?: number
  rows?: number
}

export interface TerminalOpenResult {
  sessionId: string
}

export interface TerminalDataEvent {
  sessionId: string
  data: string
}

export interface TerminalExitEvent {
  sessionId: string
  exitCode: number | null
}

// ---------------------------------------------------------------------------
// M4-05: general file operations for the in-app code editor, scoped to a
// worktree/checkout root path (see `src/main/files/file-service.ts`).
// ---------------------------------------------------------------------------

export interface FileTreeNode {
  name: string
  /** Forward-slash relative path from the scoped root, e.g. "src/main/index.ts". */
  path: string
  kind: 'file' | 'folder'
  /** Present (possibly empty) only for `kind: 'folder'`. */
  children?: FileTreeNode[]
}

export interface FileReadResult {
  /** `null` when `binary` is true — the caller shows a read-only notice instead. */
  content: string | null
  binary: boolean
}

export interface FileHeadReadResult {
  /** `null` when the path doesn't exist at HEAD (untracked/new file) — the
   *  diff view treats this as "everything is an addition". */
  content: string | null
}

export type FileCreateKind = 'file' | 'folder'

export interface FileChangedEvent {
  rootPath: string
  path: string
  content: string
}

// M4-08: one stdout/stderr chunk from a dev server, streamed over
// DEV_SERVER_DATA — see `src/main/worktree/dev-server.ts`.
export interface DevServerOutputEvent {
  worktreeSessionId: string
  stream: 'stdout' | 'stderr'
  data: string
  at: number
}

// M4-07: current dev-server status for a worktree, for the live-preview
// pane — `null` means no dev server has ever been started for this
// worktree session (e.g. `environment.start` isn't configured).
export interface DevServerStatus {
  port: number
  pid: number
  /** True once the tracked process has a pid — matches `dev-server.ts`'s
   *  own "has a pid" == "running" convention; not an HTTP-level readiness
   *  probe (see that file's header comment). */
  running: boolean
}

// QA fix round (M4): result of `dev-server:start` — wraps `startDevServer`'s
// `DevServerHandle | null` (defined in `src/main/worktree/dev-server.ts`,
// not shared) in a shape the renderer doesn't need the full internal handle
// for. `started: false` mirrors `startDevServer`'s own no-op return (no
// `environment.start` configured for this platform) — not an error, since
// not every project runs a dev server.
export interface DevServerStartResult {
  started: boolean
  port: number | null
}

export interface WorktreeSession {
  id: string
  runId: string
  projectId: string
  path: string
  branch: string
  portAssignments: Record<string, number>
  status: 'active' | 'completed' | 'failed'
  startedAt: number
  completedAt: number | null
}

// IPC channel names
export const IPC_CHANNELS = {
  PROJECTS_REGISTER: 'projects:register',
  PROJECTS_LIST: 'projects:list',
  TASKS_CREATE: 'tasks:create',
  TASKS_LIST: 'tasks:list',
  TASKS_UPDATE: 'tasks:update',
  /** All of the Board's own settings, by the name of the method. */
  BOARD_CALL: 'board:call',
  TASKS_DELETE: 'tasks:delete',
  TASKS_GET_IMAGES: 'tasks:get-images',
  TASKS_ATTACH_ITEM: 'tasks:attach-item',
  TASKS_GET_ITEM: 'tasks:get-item',
  RUNS_GET: 'runs:get',
  RUNS_GET_LATEST: 'runs:get-latest',
  RUN_STEP_STARTED: 'run:step-started',
  RUN_MESSAGE: 'run:message',
  RUN_STEP_COMPLETED: 'run:step-completed',
  RUN_COMPLETED: 'run:completed',
  RUN_FAILED: 'run:failed',
  RUN_GATE_PENDING: 'run:gate-pending',
  RUN_RESOLVE_GATE: 'run:resolve-gate',
  RUN_STOP: 'run:stop',
  RUN_LIST_FILES: 'run:list-files',
  RUN_OPEN_WORK: 'run:open-work',
  RUN_DELETE_WORK: 'run:delete-work',
  RUN_ADD_TO_PROJECT: 'run:add-to-project',
  // M3-07b: read-only, project-scoped — every currently-active (unresolved)
  // pause across the project's runs, for the Hub's "needs you" list.
  RUN_GET_ACTIVE_PAUSES: 'run:get-active-pauses',
  // M3 Phase G: exposes the already-written run-concurrency-service
  // getRunLimit/setRunLimit (M3-01/M3-02) through IPC so a developer can
  // actually change a project's run-limit setting from the app's own UI.
  STARTS_LIST: 'starts:list',
  STARTS_SET_ON: 'starts:set-on',
  STARTS_ANSWER: 'starts:answer',
  STARTS_RENAME_PIPELINE: 'starts:rename-pipeline',
  RUNS_GET_LIMIT: 'runs:get-limit',
  RUNS_SET_LIMIT: 'runs:set-limit',
  SETTINGS_SET_THEME: 'settings:set-theme',
  SETTINGS_GET_THEME: 'settings:get-theme',
  SETTINGS_SET_EXPERIENCE_LEVEL: 'settings:set-experience-level',
  SETTINGS_GET_EXPERIENCE_LEVEL: 'settings:get-experience-level',
  DIALOG_OPEN_PROJECT: 'dialog:open-project',
  PROJECTS_CLONE: 'projects:clone',
  PROJECTS_CREATE_PRACTICE: 'projects:create-practice',
  PROJECTS_CREATE_SAMPLE: 'projects:create-sample',
  PROJECTS_CREATE_NEW: 'projects:create-new',
  PROJECT_CREATE_YAML: 'project:create-shopfloor-yaml',
  PROJECT_FACTS: 'project:facts',
  YAML_PARSE: 'yaml:parse',
  PROVIDERS_PING: 'providers:ping',
  PROVIDERS_TEST_CONNECTION: 'providers:test-connection',
  PROVIDERS_LIST_MODELS: 'providers:list-models',
  // M5-08: the evaluation picker's data source — every *online* provider's
  // listModels() result, grouped and labeled for display. Distinct from
  // PROVIDERS_LIST_MODELS above (which takes one provider name and returns
  // its raw model ids, online or not) — this channel takes no arguments,
  // checks getStatuses() itself, and omits offline/never-configured
  // providers entirely rather than returning them disabled. See
  // EvaluationProviderGroup below.
  PROVIDERS_LIST_EVALUATION_MODELS: 'providers:list-evaluation-models',
  WORKTREE_LIST_SESSIONS: 'worktree:list-sessions',
  WORKTREE_CLEANUP_ORPHANS: 'worktree:cleanup-orphans',
  // M4-09: resolves a specific run's worktree (if any) — the Code screen's
  // run-scoped route uses this to decide between a worktree path and the
  // project's main checkout.
  WORKTREE_GET_SESSION_FOR_RUN: 'worktree:get-session-for-run',
  RUNS_SUBMIT: 'runs:submit',
  PIPELINE_LOAD: 'pipeline:load',
  PIPELINE_UPDATE: 'pipeline:update',
  PIPELINE_UPDATED: 'pipeline:updated',
  PIPELINE_CONFLICT: 'pipeline:conflict',
  PIPELINE_RESOLVE_CONFLICT: 'pipeline:resolve-conflict',
  PIPELINE_GET_SOURCE: 'pipeline:get-source',
  PIPELINE_SAVE_SOURCE: 'pipeline:save-source',
  PIPELINE_GENERATE_FROM_DESCRIPTION: 'pipeline:generate-from-description',
  PROVIDERS_PING_ALL: 'providers:ping-all',
  PROVIDERS_STATUS_CHANGED: 'providers:status-changed',
  PROVIDERS_SAVE_KEY: 'providers:save-key',
  PROVIDERS_HAS_KEY: 'providers:has-key',
  PROVIDERS_CLEAR_KEY: 'providers:clear-key',
  PROVIDERS_GET_CONFIG: 'providers:get-config',
  PROVIDERS_SAVE_CONFIG: 'providers:save-config',
  WAVES_GET_STEPS: 'waves:get-steps',
  WAVES_GET_SUMMARY: 'waves:get-summary',
  WAVES_GET_STEP_RUN_COUNTS: 'waves:get-step-run-counts',
  EXERCISES_OPEN: 'exercises:open',
  EXERCISES_LIST: 'exercises:list',
  EXERCISES_SUBMIT: 'exercises:submit',
  EXERCISES_GET_XP: 'exercises:get-xp',
  RECOMMENDATIONS_READY: 'recommendations:ready',
  RECOMMENDATIONS_LIST: 'recommendations:list',
  RECOMMENDATIONS_DISMISS: 'recommendations:dismiss',
  GRADING_RUN_NOW: 'grading:run-now',
  GRADING_GET_LATEST: 'grading:get-latest',
  GRADING_GET_HISTORY: 'grading:get-history',
  IMPROVEMENT_NOTIFICATION_CREATED: 'improvement:notification-created',
  IMPROVEMENT_LIST_NOTIFICATIONS: 'improvement:list-notifications',
  IMPROVEMENT_DISMISS_NOTIFICATION: 'improvement:dismiss-notification',
  GITHUB_STATUS: 'github:status',
  GITHUB_START_DEVICE_FLOW: 'github:start-device-flow',
  GITHUB_POLL_DEVICE_FLOW: 'github:poll-device-flow',
  GITHUB_DISCONNECT: 'github:disconnect',
  GITHUB_CONNECT_TOKEN: 'github:connect-token',
  GITHUB_GET_PROJECT_SETUP: 'github:get-project-setup',
  GITHUB_CONNECT_REPO: 'github:connect-repo',
  GITHUB_CREATE_REPO: 'github:create-repo',
  GITHUB_LIST_ISSUES: 'github:list-issues',
  GITHUB_LIST_LABELS: 'github:list-labels',
  GITHUB_LIST_PULL_REQUESTS: 'github:list-pull-requests',
  GITHUB_GET_PULL_REQUEST_DIFF: 'github:get-pull-request-diff',
  GITHUB_LIST_REVIEW_COMMENTS: 'github:list-review-comments',
  GITHUB_POST_REVIEW_COMMENT: 'github:post-review-comment',
  GITHUB_SUBMIT_REVIEW: 'github:submit-review',
  GITHUB_MERGE_PULL_REQUEST: 'github:merge-pull-request',
  GITHUB_GET_CHECK_RUNS: 'github:get-check-runs',
  GITHUB_GET_DEPLOYMENT_STATUSES: 'github:get-deployment-statuses',
  GITHUB_GET_PULL_REQUEST_CHECKS_SUMMARY: 'github:get-pull-request-checks-summary',
  // M3-09: PR comprehension gate — generates a diff-grounded multiple-choice
  // question for the Full explanation level's approve flow, and grades an
  // answer against it. See `src/main/integrations/pr-comprehension.ts`.
  GITHUB_GENERATE_PR_COMPREHENSION_QUESTION: 'github:generate-pr-comprehension-question',
  GITHUB_CHECK_PR_COMPREHENSION_ANSWER: 'github:check-pr-comprehension-answer',
  // M5-02: merge-commit attribution + "held after merge" status.
  // RUNS_LIST_MERGED backs the manual-flag UI (every run with a persisted
  // merge SHA, plus its current flags). RUNS_FLAG_HELD_AFTER_MERGE is the
  // manual "flag as reverted" action (takes effect immediately, no confirm
  // step). The HELD_AFTER_MERGE_* trio is the automatic/suggested path's
  // confirm/reject UI — list-pending only ever returns `status='pending'`
  // rows; confirm/reject move a row out of that list permanently.
  RUNS_LIST_MERGED: 'runs:list-merged',
  RUNS_FLAG_HELD_AFTER_MERGE: 'runs:flag-held-after-merge',
  HELD_AFTER_MERGE_LIST_PENDING: 'held-after-merge:list-pending',
  HELD_AFTER_MERGE_CONFIRM: 'held-after-merge:confirm',
  HELD_AFTER_MERGE_REJECT: 'held-after-merge:reject',
  // Post-milestone-5 rule-override display ticket: read-only, run-scoped —
  // every recorded override for a run (see `rule-override-service.ts`'s
  // `getRuleOverridesForRun`). Same "list records for a run" family as
  // RUNS_LIST_MERGED/HELD_AFTER_MERGE_LIST_PENDING above.
  RULE_OVERRIDES_LIST_FOR_RUN: 'rule-overrides:list-for-run',
  // M5-10: the `rewrite_skill` approval gate. LIST returns every proposal
  // for a project (pending first); APPROVE writes the file and resolves the
  // proposal; REJECT discards it without writing anything. CREATED is the
  // streamed push event `trigger-orchestrator.ts`'s `rewriteSkill` sends the
  // moment a new pending proposal is inserted — same pattern as
  // IMPROVEMENT_NOTIFICATION_CREATED.
  REWRITE_SKILL_PROPOSALS_LIST: 'rewrite-skill-proposals:list',
  REWRITE_SKILL_PROPOSALS_APPROVE: 'rewrite-skill-proposals:approve',
  REWRITE_SKILL_PROPOSALS_REJECT: 'rewrite-skill-proposals:reject',
  REWRITE_SKILL_PROPOSAL_CREATED: 'rewrite-skill-proposals:created',
  // M5-03: effectiveness/efficiency metrics, per pipeline and per node within
  // a pipeline. See `src/main/pipeline/metrics-service.ts`'s top comment for
  // the "which pipeline produced this run" proxy caveat — a known schema gap,
  // not a bug.
  METRICS_GET_PIPELINE: 'metrics:get-pipeline',
  TECH_DEBT_GET: 'tech-debt:get',
  TECH_DEBT_CHECK: 'tech-debt:check',
  TECH_DEBT_GET_TOOLING: 'tech-debt:get-tooling',
  TECH_DEBT_SAVE_TOOLING: 'tech-debt:save-tooling',
  APP_GET_VERSION: 'app:get-version',
  APP_GET_SYSTEM: 'app:get-system',
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_INSTALL: 'update:install',
  UPDATE_DOWNLOADED: 'update:downloaded',
  IMAGES_READ: 'images:read',
  TOOL_SERVERS_LIST: 'tool-servers:list',
  TOOL_SERVERS_SAVE: 'tool-servers:save',
  TOOL_SERVERS_REMOVE: 'tool-servers:remove',
  TOOL_SERVERS_TEST: 'tool-servers:test',
  RUN_GET_MESSAGES: 'run:get-messages',
  RULES_DRAFT_FROM_TEXT: 'rules:draft-from-text',
  RUN_MANUAL_TAKEOVER: 'run:manual-takeover',
  AUTHORIZED_TARGETS_GET: 'authorized-targets:get',
  AUTHORIZED_TARGETS_SAVE: 'authorized-targets:save',
  /** All of the vault's, by the name of the method. */
  VAULT_CALL: 'vault:call',
  VAULT_CHANGED: 'vault:changed',
  /** All of the Schematic editor's, by the name of the method. */
  SCHEMATIC_CALL: 'schematic:call',
  /** All of the Packet analyzer's, by the name of the method. */
  CAPTURE_CALL: 'capture:call',
  CAPTURE_PROGRESS: 'capture:progress',
  RUN_SPACE_GET: 'run-space:get',
  RUN_SPACE_SAVE_LIMITS: 'run-space:save-limits',
  RUN_SPACE_START: 'run-space:start',
  RUN_SPACE_STOP: 'run-space:stop',
  RUN_SPACE_EVENT: 'run-space:event',
  RUN_SPACE_SET_UP: 'run-space:set-up',
  RUN_SPACE_RECORD: 'run-space:record',
  RUN_SPACE_SNAPSHOT: 'run-space:snapshot',
  TOOL_LESSONS_PROGRESS: 'tool-lessons:progress',
  TOOL_LESSONS_SAVE: 'tool-lessons:save',
  TOOL_LESSONS_PRACTICE: 'tool-lessons:practice',
  TOOL_LIBRARY_LIST: 'tool-library:list',
  TOOL_LIBRARY_CREATE: 'tool-library:create',
  TOOL_LIBRARY_CHANGE: 'tool-library:change',
  TOOL_LIBRARY_APPROVE: 'tool-library:approve',
  TOOL_LIBRARY_COPY: 'tool-library:copy',
  TOOL_LIBRARY_IMPORT: 'tool-library:import',
  TOOL_LIBRARY_EXPORT: 'tool-library:export',
  TOOL_LIBRARY_FIND_USES: 'tool-library:find-uses',
  TOOL_LIBRARY_UPDATE_DESIGNS: 'tool-library:update-designs',
  TOOL_LIBRARY_DELETE: 'tool-library:delete',
  LIBRARY_LIST_ITEMS: 'library:list-items',
  LIBRARY_GET_ITEM: 'library:get-item',
  LIBRARY_CREATE_ITEM: 'library:create-item',
  LIBRARY_UPDATE_ITEM: 'library:update-item',
  LIBRARY_LIST_PROJECTS: 'library:list-projects',
  LIBRARY_TAKE_NEW_VERSION: 'library:take-new-version',
  LIBRARY_LIST_LOCAL_COPIES: 'library:list-local-copies',
  LIBRARY_GET_LOCAL_COPY: 'library:get-local-copy',
  LIBRARY_COPY_ITEM_INTO_PROJECT: 'library:copy-item-into-project',
  LIBRARY_UPDATE_LOCAL_COPY: 'library:update-local-copy',
  LIBRARY_PUBLISH_LOCAL_COPY_BACK: 'library:publish-local-copy-back',
  LIBRARY_PICK_IMPORT_DIRECTORY: 'library:pick-import-directory',
  LIBRARY_IMPORT_CLAUDE_DIRECTORY: 'library:import-claude-directory',
  LIBRARY_IMPORT_CURSOR_DIRECTORY: 'library:import-cursor-directory',
  LIBRARY_COMMIT_IMPORT: 'library:commit-import',
  LIBRARY_SUGGEST_CONTENT: 'library:suggest-content',
  // M4-04: human-facing interactive terminal sessions (see TerminalOpenParams
  // above). TERMINAL_DATA/TERMINAL_EXIT are streamed events, one per chunk,
  // keyed by sessionId — same `webContents.send` pattern as RUN_MESSAGE.
  TERMINAL_OPEN: 'terminal:open',
  TERMINAL_WRITE: 'terminal:write',
  TERMINAL_RESIZE: 'terminal:resize',
  TERMINAL_CLOSE: 'terminal:close',
  TERMINAL_DATA: 'terminal:data',
  TERMINAL_EXIT: 'terminal:exit',
  // M4-05: general file operations for the in-app code editor, scoped to a
  // worktree/checkout root path. FILES_CHANGED is a streamed event (like
  // TERMINAL_DATA/PIPELINE_UPDATED) for a path the renderer has watched via
  // FILES_WATCH, fired when that file changes on disk from something other
  // than this app's own FILES_WRITE call.
  FILES_LIST: 'files:list',
  FILES_READ: 'files:read',
  FILES_READ_AT_HEAD: 'files:read-at-head',
  FILES_WRITE: 'files:write',
  FILES_CREATE: 'files:create',
  FILES_DELETE: 'files:delete',
  FILES_RENAME: 'files:rename',
  FILES_WATCH: 'files:watch',
  FILES_UNWATCH: 'files:unwatch',
  FILES_CHANGED: 'files:changed',
  // M4-08: dev-server stdout/stderr streaming for the Code pane's Logs view
  // (`LogsPane.tsx`) — same watch/unwatch + streamed-event pattern as
  // FILES_WATCH/FILES_UNWATCH/FILES_CHANGED, since a dev server's own
  // lifecycle (M4-06) is independent of whether a Logs pane happens to be
  // open watching it. Keyed by worktreeSessionId, same as `dev-server.ts`'s
  // own `liveProcesses` map.
  DEV_SERVER_GET_OUTPUT: 'dev-server:get-output',
  DEV_SERVER_WATCH: 'dev-server:watch',
  DEV_SERVER_UNWATCH: 'dev-server:unwatch',
  DEV_SERVER_DATA: 'dev-server:data',
  // M4-07: live-preview status query (port/pid/running), wrapping
  // `getDevServerSession` — see `src/main/worktree/dev-server.ts`.
  DEV_SERVER_GET_STATUS: 'dev-server:get-status',
  // QA fix round (M4): the actually-missing wiring — `startDevServer`/
  // `stopDevServer` (M4-06) were correct and unit-tested but never reachable
  // from the shipped app. These are the Preview pane's Start/Stop control.
  DEV_SERVER_START: 'dev-server:start',
  DEV_SERVER_STOP: 'dev-server:stop',
  // Cheap up-front check so the Start control can be disabled rather than
  // invite a click that `startDevServer` itself would just no-op on.
  DEV_SERVER_HAS_START_SCRIPT: 'dev-server:has-start-script',
  // M5-09: the evaluation matrix — runs a pipeline once per selected model
  // (M5-08's picker), each genuinely overridden (M5-07), through the real
  // submitRun/run-limit/queue machinery, and reports quality/time/usage per
  // model. See `src/main/pipeline/evaluation-service.ts`'s top comment for
  // the disposable-worktree guarantee (reuses `executePipeline`'s own
  // per-run worktree + cleanup, unchanged) and the Hub/Board-exclusion
  // mechanism (a reserved task-title marker, pending a real schema column —
  // see the filed question).
  EVALUATION_RUN: 'evaluation:run',
  // Milestone 6 Phase 2 — courses. M6-04: export writes a self-contained
  // bundle file and returns its new version stamp; import reads one back
  // and returns the keep/drop-by-lesson-ID reconciliation summary. M6-05:
  // the lesson-unlock graph canvas's read/save. COURSES_DELETE_LESSON is the
  // explicit node-removal action kept separate from a graph save (see
  // `lesson-graph-service.ts`'s header comment). M6-07: tutor rule sets
  // (course-default or lesson-override, by opaque ref id) and the
  // graded-file-write guardrail check.
  COURSES_CREATE: 'courses:create',
  COURSES_COPY: 'courses:copy',
  COURSES_UPDATE: 'courses:update',
  COURSES_DELETE: 'courses:delete',
  COURSES_EXPORT: 'courses:export',
  COURSES_IMPORT: 'courses:import',
  COURSES_COMMANDS_TO_ALLOW: 'courses:commands-to-allow',
  COURSES_ALLOW_COMMANDS: 'courses:allow-commands',
  COURSES_GET: 'courses:get',
  COURSES_SET_DEFAULT_TUTOR_RULES_REF: 'courses:set-default-tutor-rules-ref',
  COURSES_GET_GRAPH: 'courses:get-graph',
  COURSES_SAVE_GRAPH: 'courses:save-graph',
  COURSES_DELETE_LESSON: 'courses:delete-lesson',
  TUTOR_RULES_GET: 'tutor-rules:get',
  TUTOR_RULES_SAVE: 'tutor-rules:save',
  TUTOR_RULES_CHECK_FILE_WRITE: 'tutor-rules:check-file-write',
  // M6-06 — the lesson-content-block editor (text/code-task/quiz blocks).
  LESSON_CONTENT_LIST_BLOCKS: 'lesson-content:list-blocks',
  LESSON_CONTENT_SAVE_BLOCKS: 'lesson-content:save-blocks',
  // M6-12 — AI draft assist for lesson content (opens into the same manual
  // editor above, never auto-saved).
  LESSON_CONTENT_GENERATE_FROM_DESCRIPTION: 'lesson-content:generate-from-description',
  // M6-13 — open-ended quiz grading via the grading engine's `DimensionGrade`.
  LESSON_CONTENT_GRADE_OPEN_ENDED: 'lesson-content:grade-open-ended',

  // Milestone 6 Phase 3. M6-08: the lesson-scoped tutor activity feed plus
  // the tutor's reactive-only sandbox file-write action (refusal/redirect).
  LESSON_ACTIVITY_LIST: 'lesson-activity:list',
  LESSON_ACTIVITY_RECORD_ASK: 'lesson-activity:record-ask',
  TUTOR_AGENT_INVOKE_FILE_WRITE: 'tutor-agent:invoke-file-write',
  // M6-09: the code-task authoring editor's stage/hint CRUD, dry-run
  // execution, and mandatory pre-publish gate.
  CODE_TASK_LIST_STAGES: 'code-task:list-stages',
  CODE_TASK_SAVE_STAGES: 'code-task:save-stages',
  CODE_TASK_DRY_RUN_STAGE: 'code-task:dry-run-stage',
  CODE_TASK_SUBMIT_STAGE: 'code-task:submit-stage',
  CODE_TASK_GET_FILES: 'code-task:get-files',
  CODE_TASK_SAVE_FILES: 'code-task:save-files',
  // M6-11: the course settings panel (sandbox-vs-real-project + track list).
  COURSES_SET_SANDBOX_MODE: 'courses:set-sandbox-mode',
  COURSES_GET_TRACK_DEFINITIONS: 'courses:get-track-definitions',
  COURSES_SAVE_TRACK_DEFINITIONS: 'courses:save-track-definitions',

  // Milestone 6 Phase 5 (final) — M6-14 course list/player, backed by
  // `course-player-service.ts`.
  COURSES_LIST: 'courses:list',
  COURSES_GET_SIDEBAR: 'courses:get-sidebar',
  COURSES_CHOOSE_TRACK: 'courses:choose-track',
  COURSES_COMPLETE_LESSON: 'courses:complete-lesson',
  COURSES_GET_ENROLLMENT: 'courses:get-enrollment',
  COURSES_SET_REAL_PROJECT: 'courses:set-real-project',
  // A single-file picker for "Import a course file…" (CourseList.stories.tsx)
  // — no prior M6 phase needed a FILE (as opposed to directory) picker
  // dialog, so none existed yet.
  DIALOG_SAVE_COURSE_FILE: 'dialog:save-course-file',
  DIALOG_OPEN_COURSE_FILE: 'dialog:open-course-file'
} as const

export type IpcChannelName = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

// M2-06: result of `pipeline:generate-from-description`. Always resolves
// (never rejects) — `ok: false` covers every fallback case (no provider
// configured, the call failing, the model's output failing graph
// validation), each carrying a developer-visible `message` instead of a
// crash or a blocked project.
export interface GeneratePipelineResult {
  ok: boolean
  pipeline?: PipelineData
  message?: string
}

// M2-10: result of `library:suggest-content` (the library editor's writing
// assistant). Same never-throws-to-the-renderer shape as
// `GeneratePipelineResult` above — `ok: false` covers every fallback case,
// each carrying a developer-visible `message`. The assistant only ever
// *proposes* `content`; nothing is saved until the developer explicitly
// applies it via `library:update-local-copy` (AC: never applied without
// approval).
export interface SuggestLibraryContentResult {
  ok: boolean
  content?: string
  message?: string
}

export interface ProviderStatus {
  name: string
  online: boolean
  checkedAt: number
}

/** What Claude is used with: the sign-in of Claude Code on this computer, or an API key. */
export type ClaudeSignIn = 'subscription' | 'api_key'

export interface ProviderConfig {
  /** Claude only */
  signIn?: ClaudeSignIn
  /** e.g. 'http://localhost:11434' for Ollama; undefined for key-based providers */
  baseUrl?: string
}

// M5-08: `providers:list-evaluation-models` response shapes — mirrors the
// UX prototype's `EvalModelEntry`/`EvalProviderGroup`
// (`src/stories/EvaluationModelPicker.stories.tsx`) exactly, since that
// prototype is the approved interaction model this type backs.
export interface EvaluationModelEntry {
  id: string
  label: string
}

export interface EvaluationProviderGroup {
  id: string
  label: string
  /** true for a provider with exactly one (placeholder) model — e.g.
   *  Codex/Grok Build — rendered as a single fixed checkable row, never an
   *  expandable group with a redundant "select all". */
  singleModel: boolean
  models: EvaluationModelEntry[]
}

// M5-09: `evaluation:run`'s response shape — mirrors
// `evaluation-service.ts`'s `EvaluationModelResult`/`EvaluationRunResult`
// exactly. `grades` reuses the existing `DimensionGrade` shape
// (dimension/grade/rationale) `grading:get-latest` already returns.
export interface EvaluationModelResult {
  model: string
  runId: string
  status: 'success' | 'failed'
  error: string | null
  durationMs: number | null
  inputTokens: number | null
  outputTokens: number | null
  grades: DimensionGrade[]
}

export interface EvaluationRunResult {
  pipelineName: string
  results: EvaluationModelResult[]
}

export interface WaveStep {
  id: string
  runId: string
  stepName: string
  stepType: string
  status: 'queued' | 'running' | 'complete' | 'failed' | 'blocked'
  inputTokens: number | null
  outputTokens: number | null
  durationMs: number | null
  startedAt: number | null
  completedAt: number | null
  /** 'person' when a person took the step over and did it themselves. */
  doneBy?: 'person'
  /** What the tool of this step measured, when it ran one. */
  result?: ToolResult
  /** What the step returned, in short. */
  items?: Array<{ type: string; name: string }>
  /** Every use of Shopfloor's tools by the step's agent, in order. */
  toolUses?: AgentToolUse[]
}

/** One use of a tool by an agent. */
export interface AgentToolUse {
  tool: string
  action: string
  /** What the agent asked for, as JSON. Long input is cut. */
  input: string
  result?: ToolResult
  /** Why there is no result: it was refused, or the tool broke down. */
  problem?: string
  at: string
}

// M3-02: how many non-terminal runs of the same task are currently at or past
// a given step — surfaced so the (later, M3-07) Hub screen can show "N runs"
// on a step and list them, when the same pipeline is running concurrently.
export interface StepRunCount {
  runId: string
  status: WaveStep['status']
}

/** One rule that a file breaks, in `count` places. `line` is the first of them. */
export interface DebtProblem {
  file: string
  rule: string
  severity: 'error' | 'warning'
  line: number
  count: number
  message: string
  since: number
}

/** The counts are only complete when no tool failed. */
export interface DebtCheck {
  at: number
  errors: number
  warnings: number
  failures: Array<{ command: string; reason: string }>
}

export interface TechDebt {
  /** False when the project has no code in a language that Shopfloor has a check for. */
  canCheck: boolean
  problems: DebtProblem[]
  /** Oldest first. */
  checks: DebtCheck[]
}

export interface WaveSummary {
  runId: string
  totalInputTokens: number | null
  totalOutputTokens: number | null
  steps: WaveStep[]
  previousWave: { totalInputTokens: number | null; totalOutputTokens: number | null } | null
}

/** An optional exercise about the code that a run changed. */
export interface RunExercise {
  id: string
  runId: string
  projectId: string
  title: string
  /** The part of the run's change that it is about. */
  change: string
  startingCode: string
  /** Whether code can check the answer. Otherwise the person compares it with the change. */
  hasCheck: boolean
  xp: number
  completed: boolean
  createdAt: number
}

export interface ExerciseResult {
  passed: boolean
  /** What the check said, when it did not pass. */
  output: string
}

export type SuggestionType = 'model_swap' | 'output_caching' | 'context_window'

export type DetectedLanguage = 'javascript' | 'typescript' | 'python' | 'go'

export interface ToolingChoice {
  language: DetectedLanguage
  command: string
}

export interface ToolingConfig {
  tools: ToolingChoice[]
}

export interface GithubStatus {
  connected: boolean
  /** Whether this build can sign in through the browser; a token always works. */
  browserSignIn: boolean
}

/** What Review needs to know to connect a project to GitHub. */
export interface GithubProjectSetup extends GithubStatus {
  /** Null while signed out, or when GitHub can't be reached. */
  login: string | null
  /** The repository in shopfloor.yaml, as owner/name. */
  repo: string | null
  /** Where the project pushes now. */
  originUrl: string | null
  /** The same as owner/name, or null when it isn't on GitHub. */
  originRepo: string | null
  hasCommits: boolean
  opensPullRequests: boolean
  /** The folder's name, as GitHub would write it. */
  suggestedName: string
}

export interface GithubDeviceFlowStart {
  deviceCode: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export type GithubDeviceFlowPollResult =
  | { status: 'pending' }
  | { status: 'slow_down'; interval: number }
  | { status: 'success' }
  | { status: 'expired' }
  | { status: 'error'; message: string }

// ---------------------------------------------------------------------------
// PR review (M3-04) — mirrors `src/main/integrations/github.ts`'s shapes
// exactly, for the same reason as GithubIssueSummary above: shared/ is the
// renderer-visible boundary, main-process-only modules are not importable
// from preload/renderer code.
// ---------------------------------------------------------------------------

export interface GithubPullRequestSummary {
  number: number
  title: string
  body: string
  url: string
  author: string
  draft: boolean
  headRef: string
  headSha: string
  baseRef: string
}

export interface GithubPullRequestFile {
  filename: string
  status: string
  additions: number
  deletions: number
  changes: number
  patch: string | null
}

/** `LEFT` is the code before the change, `RIGHT` after it. */
export type DiffSide = 'LEFT' | 'RIGHT'

export interface PostReviewCommentParams {
  place:
    | { replyTo: number }
    | {
        path: string
        line: number
        side: DiffSide
        /** The first line, when the comment is about more than one. */
        start?: { line: number; side: DiffSide }
        commitSha: string
      }
  body: string
}

export interface GithubReviewComment {
  id: number
  /** The comment that started the thread, when this one is a reply. */
  replyTo: number | null
  path: string
  /** Null when the line is no longer in the diff. */
  line: number | null
  side: DiffSide
  startLine: number | null
  body: string
  author: string
  createdAt: number
  url: string
}

export interface SubmitPullRequestReviewParams {
  event: 'APPROVE' | 'REQUEST_CHANGES'
  body?: string
}

export interface GithubReviewResult {
  id: number
  state: string
  url: string
}

export interface MergePullRequestParams {
  method?: 'merge' | 'squash' | 'rebase'
}

export interface GithubMergeResult {
  merged: boolean
  sha: string
  message: string
  // M5-02: the run that produced this PR, resolved server-side from the
  // merged branch's name against `runs.branch_name` (same
  // `shopfloor/run-<id prefix>` convention `worktree/manager.ts` already
  // uses) — null if no run's branch matches (e.g. a PR not opened by this
  // app). Present so a successful merge can also persist the merge SHA
  // against that run (`run_merges`) without any extra round trip.
  runId: string | null
}

// M5-02 — "held after merge" status. See
// `src/main/game/held-after-merge.ts` for the metric-read invariant: a
// 'rejected' suggestion must never count as held, and a 'pending' one
// doesn't count until confirmed.
export type HeldAfterMergeSource = 'manual' | 'suggested'
export type HeldAfterMergeStatus = 'active' | 'pending' | 'confirmed' | 'rejected'

export interface HeldAfterMergeFlag {
  id: string
  runId: string
  source: HeldAfterMergeSource
  status: HeldAfterMergeStatus
  rationale: string | null
  createdAt: number
  resolvedAt: number | null
}

// Post-milestone-5 rule-override display ticket. Mirrors
// `src/main/pipeline/rule-override-service.ts`'s own `RuleOverride`
// exactly, same reason as `MergedRunSummary`/`HeldAfterMergeFlag` above:
// shared/ is the renderer-visible boundary, main-process-only modules are
// not importable from preload/renderer code.
export interface RuleOverride {
  id: string
  runId: string
  nodeId: string
  ruleId: string
  overriddenBy: string
  reason: string
  createdAt: number
}

export interface MergedRunSummary {
  runId: string
  taskTitle: string
  mergeCommitSha: string
  mergedAt: number
  flags: HeldAfterMergeFlag[]
}

export interface PendingMergeAttributionSuggestion extends HeldAfterMergeFlag {
  taskTitle: string
  mergeCommitSha: string
}

// M5-10: the `rewrite_skill` approval-gate queue. Mirrors
// `src/main/game/rewrite-skill-proposals.ts`'s `RewriteSkillProposal`
// exactly — see that module for the "never writes `targetPath` until
// approved" invariant.
export type RewriteSkillProposalStatus = 'pending' | 'approved' | 'rejected'

export interface RewriteSkillProposal {
  id: string
  projectId: string
  dimension: string
  targetPath: string
  oldContent: string | null
  newContent: string
  rationale: string
  status: RewriteSkillProposalStatus
  /** The run with the low grade. Null on changes from before this was stored. */
  runId: string | null
  /** The task is tried again once the change is accepted. */
  retry: boolean
  createdAt: number
  resolvedAt: number | null
}

// M5-03: effectiveness/efficiency metrics. Mirrors
// `src/main/pipeline/metrics-service.ts`'s types exactly — see that module's
// top comment for the "which pipeline produced this run" proxy caveat.
export interface EffectivenessMetrics {
  runCount: number
  noReworkRate: number | null
  mergedCount: number
  heldRate: number | null
  flaggedRate: number | null
}

export interface EfficiencyMetrics {
  runCount: number
  avgDurationMs: number | null
  totalDurationMs: number | null
  totalInputTokens: number | null
  totalOutputTokens: number | null
}

export interface NodeMetrics {
  stepName: string
  effectiveness: EffectivenessMetrics
  efficiency: EfficiencyMetrics
}

export interface PipelineMetrics {
  pipelineName: string
  runCount: number
  effectiveness: EffectivenessMetrics
  efficiency: EfficiencyMetrics
  nodes: NodeMetrics[]
}

// ---------------------------------------------------------------------------
// CI check-runs + deploy status (M3-05) — mirrors
// `src/main/integrations/github.ts`'s shapes exactly, same reason as the rest
// of this file's Github* types.
// ---------------------------------------------------------------------------

export interface GithubCheckRun {
  name: string
  status: string
  conclusion: string | null
}

export interface GithubDeploymentStatus {
  environment: string
  state: string
}

export interface GithubPullRequestChecksSummary {
  headSha: string
  checkRuns: GithubCheckRun[]
  deploymentStatuses: GithubDeploymentStatus[]
  hasFailure: boolean
}

// ---------------------------------------------------------------------------
// PR comprehension gate (M3-09) — mirrors
// `src/main/integrations/pr-comprehension.ts`'s shapes, same reason as the
// rest of this file's Github* types. `correctId` deliberately never appears
// here: grading happens in the main process (`checkPrComprehensionAnswer`),
// keyed by `questionId`, so the renderer only ever sees the question it
// should ask, never the answer.
// ---------------------------------------------------------------------------

export interface PrComprehensionChoice {
  id: string
  text: string
}

export interface PrComprehensionQuestion {
  questionId: string
  prompt: string
  choices: PrComprehensionChoice[]
}

export interface GeneratePrComprehensionQuestionResult {
  ok: boolean
  question?: PrComprehensionQuestion
  message?: string
}

export interface CheckPrComprehensionAnswerResult {
  ok: boolean
  correct?: boolean
  message?: string
}

// ---------------------------------------------------------------------------
// Library (M2-02/M2-03) — global items + per-project local copies.
// Shapes mirror `src/main/library/library-service.ts`'s `LibraryItem` /
// `LocalLibraryCopy` exactly; duplicated here (rather than imported) because
// shared/ is the boundary preload/renderer code is allowed to import from —
// main-process-only modules are not.
// ---------------------------------------------------------------------------

export type LibraryItemKind = 'skill' | 'rule' | 'prompt' | 'persona' | 'tool'

export const LIBRARY_ITEM_KINDS: readonly LibraryItemKind[] = [
  'skill',
  'rule',
  'prompt',
  'persona',
  'tool'
]

export interface LibraryItem {
  id: string
  kind: LibraryItemKind
  name: string
  content: string
  version: number
  createdAt: number
  updatedAt: number
}

export interface LocalLibraryCopy {
  id: string
  originItemId: string
  originVersion: number
  kind: LibraryItemKind
  name: string
  content: string
  isDirty: boolean
  createdAt: number
  updatedAt: number
}

/** Whether a project has its own copy of a library item. */
export interface LibraryItemInProject {
  projectId: string
  projectName: string
  projectPath: string
  copy: LocalLibraryCopy | null
  /** Why the project could not be read. */
  problem?: string
}

export interface CreateLibraryItemInput {
  kind: LibraryItemKind
  name: string
  content: string
}

// ---------------------------------------------------------------------------
// Config import (M2-04) — draft items parsed from a `.claude/` directory or a
// Cursor rules source, before developer review. Shape mirrors
// `src/main/library/config-import.ts`'s `ConfigImportDraft` (duplicated here
// for the same reason as `LibraryItem`/`LocalLibraryCopy` above: shared/ is
// the renderer-visible boundary).
// ---------------------------------------------------------------------------

export interface ConfigImportDraft {
  kind: LibraryItemKind
  name: string
  content: string
  sourcePath: string
  skipped: boolean
  skipReason?: string
}

export interface ConfigImportCommitInput {
  kind: LibraryItemKind
  name: string
  content: string
}

export interface ConfigImportCommitResult {
  committed: Array<{ name: string; kind: LibraryItemKind; item: LibraryItem; copy?: LocalLibraryCopy }>
  failed: Array<{ name: string; kind: string; reason: string }>
}

// ---------------------------------------------------------------------------
// Milestone 6 Phase 2 — courses (M6-04/M6-05/M6-06/M6-07). Shapes mirror
// `src/main/courses/*.ts` exactly, same reason as the rest of this file's
// duplicated main-process shapes: shared/ is the renderer-visible boundary,
// main-process-only modules are not importable from preload/renderer code.
// ---------------------------------------------------------------------------

// M6-04 — course import/export + version-update reconciliation. Mirrors
// `course-bundle-service.ts`'s `ReconciliationSummary`/`CourseImportResult`.
export interface ReconciliationSummary {
  droppedLessonTitles: string[]
  addedLessonCount: number
}

export interface CourseImportResult {
  courseId: string
  reconciliation: ReconciliationSummary
  // M6-14, additive (does not change the shape Phase 2's reconciliation
  // tests assert on, which only inspect `.reconciliation`): true when this
  // import reconciled against an ALREADY-PRESENT course row (a true
  // re-import), as opposed to a brand-new course's first-ever import. The
  // version-update modal (grill decisions #28/#36) fires only on the
  // former — a first import has nothing to "update" relative to.
  isReimport?: boolean
}

/** A command of an imported course that the person has not agreed to run yet. */
export interface CourseCommand {
  stageId: string
  lessonTitle: string
  command: string
  /** What the command finds next to it, which it can run too. */
  files: CodeTaskFile[]
}

export interface CourseExportResult {
  versionStamp: string
  filePath: string
}

/** 'set' comes with Shopfloor and can only be copied; 'own' was made or copied here. */
export type CourseSourceKind = 'set' | 'imported' | 'own'

export interface CourseSummary {
  id: string
  title: string
  description: string | null
  sandboxMode: string
  defaultTutorRulesRef: string | null
  source: CourseSourceKind
}

// ---------------------------------------------------------------------------
// M6-14 (Phase 5, final) — course list/player. Mirrors
// `src/main/courses/course-player-service.ts`.
// ---------------------------------------------------------------------------

/** One card on `/learn`'s course list. */
export interface LearnerCourseSummary {
  id: string
  title: string
  description: string | null
  source: CourseSourceKind
  totalLessons: number
  completedLessons: number
}

export type SidebarLessonStatus = 'done' | 'current' | 'available' | 'locked'

export interface SidebarLessonEntry {
  id: string
  title: string
  status: SidebarLessonStatus
  trackName: string | null
  trackColor: string | null
  completionKind: LessonCompletionKind
}

/** A track-choice moment (grill decision #21) — surfaced explicitly, never auto-assigned. */
export interface PlayerTrackChoice {
  afterLessonId: string
  tracks: Array<{ name: string; color: string | null }>
}

/** The player's flattened, already-resolved sidebar for the learner's actual path. */
export interface PlayerSidebar {
  courseTitle: string
  lessons: SidebarLessonEntry[]
  trackChoice: PlayerTrackChoice | null
  currentTrack: string | null
  totalLessons: number
  completedLessons: number
  courseComplete: boolean
}

export interface EnrollmentState {
  enrollmentId: string
  currentTrack: string | null
  realProjectId: string | null
  lastSeenVersionStamp: string | null
}

// M6-05 — the lesson-unlock graph canvas. Mirrors `lesson-graph-service.ts`.
export type LessonJoinType = 'and' | 'or'
export type LessonCompletionKind = 'code-task' | 'quiz' | 'view'

export interface LessonGraphNode {
  id: string
  title: string
  optional: boolean
  trackName: string | null
  trackColor: string | null
  completionKind: LessonCompletionKind
  joinType: LessonJoinType
  tutorRulesRef: string | null
  layoutX: number | null
  layoutY: number | null
}

export interface LessonGraphEdge {
  fromLessonId: string
  toLessonId: string
}

export interface LessonGraph {
  nodes: LessonGraphNode[]
  edges: LessonGraphEdge[]
}

// M6-07 — tutor rules. Mirrors `tutor-rules-service.ts`.
export type TutorRuleTier = 'locked' | 'overridable' | 'recommended'

export interface TutorRule {
  id: string
  tier: TutorRuleTier
  label: string
}

export interface TutorRuleInput {
  tier: TutorRuleTier
  label: string
}

export interface TutorFileWriteCheckResult {
  allowed: boolean
  reason: string | null
}

// M6-06 — lesson-content-block editor. Mirrors `lesson-content-service.ts`.
export type LessonBlockKind = 'text' | 'code-task' | 'quiz'
export type QuizQuestionType = 'multiple-choice' | 'open-ended'

export interface QuizOption {
  id: string
  text: string
}

export interface QuizQuestionInput {
  questionType: QuizQuestionType
  prompt: string
  options?: QuizOption[]
  correctOptionId?: string
  expectedAnswer?: string
}

export interface QuizQuestion extends QuizQuestionInput {
  id: string
}

export interface LessonBlockInput {
  kind: LessonBlockKind
  textBody?: string
  codeTaskLessonId?: string
  questions?: QuizQuestionInput[]
}

export interface LessonBlock extends LessonBlockInput {
  id: string
  questions?: QuizQuestion[]
}

// M6-12: result of `lesson-content:generate-from-description` (the lesson
// AI-draft-assist entry point). Same never-throws-to-the-renderer shape as
// `GeneratePipelineResult` — every failure mode (no provider configured, the
// call failing, invalid model output) resolves `ok: false` with a
// developer-visible `message` instead of throwing. `blocks` is the exact
// `LessonBlockInput[]` shape `lesson-content:save-blocks` already accepts —
// the draft opens directly into the existing manual editor's state; nothing
// is saved until the author explicitly saves.
export interface GenerateLessonContentResult {
  ok: boolean
  blocks?: LessonBlockInput[]
  message?: string
}

// M6-13: result of `lesson-content:grade-open-ended` — grades a learner's
// open-ended quiz response via `grading-engine.ts`'s `gradeRun`. Same
// never-throws-to-the-renderer convention as the AI-backed handlers above.
export interface GradeOpenEndedQuizResponseResult {
  ok: boolean
  grade?: DimensionGrade
  message?: string
}

// M6-08 — the lesson-scoped tutor activity feed. Mirrors `lesson-activity-service.ts`.
export type LessonActivityActor = 'learner' | 'tutor'
export type LessonActivityKind = 'ask' | 'action' | 'blocked'

export interface LessonActivityEntry {
  id: string
  lessonId: string
  actor: LessonActivityActor
  kind: LessonActivityKind
  content: string
  createdAt: number
}

export interface TutorWriteAttempt {
  filePath: string
  content: string
}

export interface TutorActionOutcome {
  entries: LessonActivityEntry[]
  blocked: boolean
}

// M6-09 — the code-task authoring editor's stages. Mirrors `code-task-authoring-service.ts`.
export type CodeTaskDryRunStatus = 'not_run' | 'running' | 'passed' | 'failed'

export interface CodeTaskStageInput {
  id?: string
  /** Left out, the one that saving the stage's files sets stays. */
  testPath?: string
  runCommand: string
  hints: string[]
}

export interface CodeTaskStageSummary {
  id: string
  stageOrder: number
  startingFilesRef: string | null
  testPath: string
  runCommand: string
  dryRunStatus: CodeTaskDryRunStatus
  hints: string[]
}

export interface CodeTaskCheckRunResult {
  passed: boolean
  output: string
}

export interface CodeTaskFile {
  /** Relative to its own list, with forward slashes. */
  path: string
  content: string
}

/** A stage's three lists of files. Only `starting` is for the learner to see. */
export interface CodeTaskFiles {
  starting: CodeTaskFile[]
  /** Run against the learner's files. */
  check: CodeTaskFile[]
  /** The author's answer, which the check has to accept. */
  solution: CodeTaskFile[]
}

// M6-11 — the course settings panel. Mirrors `code-task-execution-service.ts`
// (sandbox mode) and `course-settings-service.ts` (track definitions).
export type CourseSandboxMode = 'sandbox' | 'real-project'

export interface CourseTrackDefinition {
  name: string
  color: string
}

export interface StoredRecommendation {
  id: string
  projectId: string
  stepName: string
  suggestionType: SuggestionType
  title: string
  description: string
  actionPayload: Record<string, unknown>
  seen: boolean
  dismissedAt: number | null
  createdAt: number
}

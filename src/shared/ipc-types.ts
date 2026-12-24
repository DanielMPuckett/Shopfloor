// Shared IPC types — used by both main process and renderer via preload bridge

export interface Project {
  id: string
  name: string
  path: string
  createdAt: number
  updatedAt: number
}

export interface Task {
  id: string
  projectId: string
  title: string
  description: string
  status: 'pending' | 'running' | 'success' | 'failed'
  createdAt: number
  updatedAt: number
  sourceIssueNumber: number | null
  sourceIssueUrl: string | null
}

export interface GithubIssueSummary {
  number: number
  title: string
  body: string
  url: string
}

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
  status: 'pending' | 'running' | 'success' | 'failed'
  branchName: string | null
  branchUrl: string | null
  startedAt: number | null
  completedAt: number | null
  error: string | null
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
  decision: 'approve' | 'reject'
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
  TASKS_GET_IMAGES: 'tasks:get-images',
  RUNS_GET: 'runs:get',
  RUN_STEP_STARTED: 'run:step-started',
  RUN_MESSAGE: 'run:message',
  RUN_STEP_COMPLETED: 'run:step-completed',
  RUN_COMPLETED: 'run:completed',
  RUN_FAILED: 'run:failed',
  RUN_GATE_PENDING: 'run:gate-pending',
  RUN_RESOLVE_GATE: 'run:resolve-gate',
  SETTINGS_SET_THEME: 'settings:set-theme',
  SETTINGS_GET_THEME: 'settings:get-theme',
  DIALOG_OPEN_PROJECT: 'dialog:open-project',
  PROJECT_CREATE_YAML: 'project:create-shopfloor-yaml',
  YAML_PARSE: 'yaml:parse',
  PROVIDERS_PING: 'providers:ping',
  PROVIDERS_TEST_CONNECTION: 'providers:test-connection',
  PROVIDERS_LIST_MODELS: 'providers:list-models',
  WORKTREE_LIST_SESSIONS: 'worktree:list-sessions',
  WORKTREE_CLEANUP_ORPHANS: 'worktree:cleanup-orphans',
  RUNS_SUBMIT: 'runs:submit',
  PIPELINE_LOAD: 'pipeline:load',
  PIPELINE_UPDATE: 'pipeline:update',
  PIPELINE_UPDATED: 'pipeline:updated',
  PIPELINE_CONFLICT: 'pipeline:conflict',
  PIPELINE_RESOLVE_CONFLICT: 'pipeline:resolve-conflict',
  PROVIDERS_PING_ALL: 'providers:ping-all',
  PROVIDERS_STATUS_CHANGED: 'providers:status-changed',
  PROVIDERS_SAVE_KEY: 'providers:save-key',
  PROVIDERS_HAS_KEY: 'providers:has-key',
  PROVIDERS_CLEAR_KEY: 'providers:clear-key',
  PROVIDERS_GET_CONFIG: 'providers:get-config',
  PROVIDERS_SAVE_CONFIG: 'providers:save-config',
  WAVES_GET_STEPS: 'waves:get-steps',
  WAVES_GET_SUMMARY: 'waves:get-summary',
  QUESTS_CREATE: 'quests:create',
  QUESTS_LIST: 'quests:list',
  QUESTS_UPDATE: 'quests:update',
  QUESTS_DELETE: 'quests:delete',
  QUESTS_LINK_RUN: 'quests:link-run',
  QUESTS_UNLINK_RUN: 'quests:unlink-run',
  BOSSES_LIST: 'bosses:list',
  MASTERY_CHALLENGE_READY: 'mastery:challenge-ready',
  MASTERY_GET_CHALLENGE: 'mastery:get-challenge',
  MASTERY_SUBMIT_SOLUTION: 'mastery:submit-solution',
  MASTERY_DISMISS: 'mastery:dismiss',
  MASTERY_GET_XP: 'mastery:get-xp',
  MASTERY_LIST: 'mastery:list',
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
  GITHUB_LIST_ISSUES: 'github:list-issues',
  TECH_DEBT_GET_TOOLING: 'tech-debt:get-tooling',
  TECH_DEBT_SAVE_TOOLING: 'tech-debt:save-tooling',
  APP_GET_VERSION: 'app:get-version',
  UPDATE_CHECK: 'update:check',
  UPDATE_DOWNLOAD: 'update:download',
  UPDATE_INSTALL: 'update:install',
  UPDATE_DOWNLOADED: 'update:downloaded',
  RUN_GET_MESSAGE_IMAGE: 'run:get-message-image',
} as const

export type IpcChannelName = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

export interface ProviderStatus {
  name: string
  online: boolean
  checkedAt: number
}

export interface ProviderConfig {
  /** e.g. 'http://localhost:11434' for Ollama; undefined for key-based providers */
  baseUrl?: string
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
}

export type QuestStatus = 'backlog' | 'active' | 'cleared'

export interface Quest {
  id: string
  projectId: string
  title: string
  description: string
  source: string | null
  criteria: string | null
  status: QuestStatus
  xpReward: number
  createdAt: number
  completedAt: number | null
}

export type BossStatus = 'active' | 'defeated'

export interface Boss {
  id: string
  findingKey: string
  file: string
  rule: string
  severity: 'error' | 'warning'
  sampleLine: number
  findingCount: number
  maxHp: number
  currentHp: number
  status: BossStatus
  createdAt: number
  defeatedAt: number | null
}

export interface QuestProgress {
  questId: string
  linkedRuns: number
  succeededRuns: number
}

export interface WaveSummary {
  runId: string
  totalInputTokens: number | null
  totalOutputTokens: number | null
  steps: WaveStep[]
  previousWave: { totalInputTokens: number | null; totalOutputTokens: number | null } | null
}

export interface MasteryChallenge {
  id: string
  runId: string
  projectId: string
  challengeType: 'implement' | 'refactor' | 'extend'
  title: string
  contextSnippet: string
  skeletonCode: string
  acceptanceTest: string | null
  xpReward: number
  completed: boolean
  dismissedAt: number | null
  createdAt: number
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

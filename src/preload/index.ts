import type { ToolLessonProgress } from '../shared/ipc-types'
import type { AuthorizedTargets, AuthorizedTargetsInput, AuthorizedTargetsState } from '../shared/authorized-targets'
import type { RunSpaceLimits, RunSpaceEvent, RunSpaceRecord, RunSpaceStart, RunSpaceState, SnapshotChanges, SnapshotInfo } from '../shared/run-space'
import { BOARD_METHODS, type BoardApi } from '../shared/board'
import { CAPTURE_METHODS, type CaptureProgress, type CapturesApi } from '../shared/captures'
import { SCHEMATIC_METHODS, type SchematicsApi } from '../shared/schematics'
import type { VaultApi } from '../shared/vault'
import { VAULT_METHODS } from '../shared/vault-methods'
import type { EntryRef, ForeignEntries, LibraryContents, LibraryEntry, LibraryUse, NewEntry, OwnPlace, UsesFound } from '../shared/library/kinds'
import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IPC_CHANNELS } from '../shared/ipc-types'
import type { McpServerDefinition } from '@shared/pipeline-types'
import type { ToolServerTool } from '@shared/tool-servers'
import type { Project, Task, TaskImage, AttachItemInput, OpenedItem, Run, RunFile, RunWithTitle, WorktreeSession, ProviderStatus, ProviderConfig, EvaluationProviderGroup, WaveStep, WaveSummary, StepRunCount, StoredRecommendation, GithubStatus, GithubProjectSetup, GithubDeviceFlowStart, GithubDeviceFlowPollResult, AgentMessage, GithubIssueFilter, GithubIssueSummary, GithubPullRequestSummary, GithubPullRequestFile, GithubReviewComment, SubmitPullRequestReviewParams, GithubReviewResult, MergePullRequestParams, GithubMergeResult, GithubCheckRun, GithubDeploymentStatus, GithubPullRequestChecksSummary, GeneratePrComprehensionQuestionResult, CheckPrComprehensionAnswerResult, ToolingConfig, GateDecisionPayload, DimensionGrade, LatestGradeResult, ImprovementNotification, DimensionGradeHistory, UpdateCheckResult, LibraryItem, LibraryItemKind, LibraryItemInProject, LocalLibraryCopy, CreateLibraryItemInput, GeneratePipelineResult, ConfigImportDraft, ConfigImportCommitInput, ConfigImportCommitResult, ExperienceLevel, SuggestLibraryContentResult, RunPause, TerminalOpenResult, TerminalDataEvent, TerminalExitEvent, FileTreeNode, FileReadResult, FileHeadReadResult, FileCreateKind, FileChangedEvent, DevServerOutputEvent, DevServerStatus, DevServerStartResult, MergedRunSummary, HeldAfterMergeFlag, PendingMergeAttributionSuggestion, RewriteSkillProposal, PipelineMetrics, EvaluationRunResult, RuleOverride, CourseImportResult, CourseCommand, CourseExportResult, CourseSummary, LessonGraph, LessonGraphNode, LessonGraphEdge, TutorRule, TutorRuleInput, TutorFileWriteCheckResult, LessonBlock, LessonBlockInput, LessonActivityEntry, TutorWriteAttempt, TutorActionOutcome, CodeTaskStageInput, CodeTaskStageSummary, CodeTaskCheckRunResult, CourseSandboxMode, CourseTrackDefinition, GenerateLessonContentResult, GradeOpenEndedQuizResponseResult, LearnerCourseSummary, PlayerSidebar, EnrollmentState, TaskChanges, TechDebt, RunExercise, ExerciseResult, PostReviewCommentParams, AutomaticStart, AutomaticStartRef, CodeTaskFiles } from '../shared/ipc-types'
import type { ProjectFacts, ProjectSetup } from '../shared/starter-pipelines'
import type { PipelineAST, PipelineConflict, RuleDraft, SaveSourceResult } from '../shared/pipeline-types'

// Custom APIs for renderer — typed bridge
const shopfloorAPI = {
  projects: {
    register: (path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_REGISTER, path) as Promise<Project>,
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_LIST) as Promise<Project[]>,
    openDialog: () =>
      ipcRenderer.invoke(IPC_CHANNELS.DIALOG_OPEN_PROJECT) as Promise<Project | null>,
    clone: (repoUrl: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_CLONE, repoUrl) as Promise<Project>,
    createSample: (model: string) => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_CREATE_SAMPLE, model) as Promise<{ project: Project; taskId: string }>,
    createPractice: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_CREATE_PRACTICE) as Promise<Project>,
    createNew: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_CREATE_NEW, name) as Promise<Project>,
    getFacts: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_FACTS, projectPath) as Promise<ProjectFacts>,
    createYaml: (projectPath: string, config: ProjectSetup) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECT_CREATE_YAML, projectPath, config) as Promise<void>
  },
  tasks: {
    create: (
      projectId: string,
      input: {
        title: string
        description: string
        images?: Array<{ name: string; dataUrl: string }>
        sourceIssueNumber?: number
        sourceIssueUrl?: string
      }
    ) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_CREATE, projectId, input) as Promise<Task>,
    list: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_LIST, projectId) as Promise<Task[]>,
    update: (projectPath: string, taskId: string, changes: TaskChanges) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_UPDATE, { projectPath, taskId, changes }) as Promise<Task>,
    delete: (projectPath: string, taskId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_DELETE, { projectPath, taskId }) as Promise<void>,
    getImages: (taskId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET_IMAGES, taskId) as Promise<TaskImage[]>,
    attachItem: (input: AttachItemInput) => ipcRenderer.invoke(IPC_CHANNELS.TASKS_ATTACH_ITEM, input) as Promise<{ taskId: string; itemId: string }>,
    /** One attached item with its content, or without `itemId` the task itself with everything attached. */
    getItem: (projectId: string, taskId: string, itemId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TASKS_GET_ITEM, { projectId, taskId, itemId }) as Promise<OpenedItem | null>
  },
  toolServers: {
    list: (projectPath: string) => ipcRenderer.invoke(IPC_CHANNELS.TOOL_SERVERS_LIST, { projectPath }) as Promise<Record<string, McpServerDefinition>>,
    save: (projectPath: string, name: string, definition: McpServerDefinition) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_SERVERS_SAVE, { projectPath, name, definition }) as Promise<Record<string, McpServerDefinition>>,
    remove: (projectPath: string, name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_SERVERS_REMOVE, { projectPath, name }) as Promise<Record<string, McpServerDefinition>>,
    test: (projectPath: string, name: string, definition: McpServerDefinition) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_SERVERS_TEST, { projectPath, name, definition }) as Promise<ToolServerTool[]>
  },
  images: {
    read: (filePath: string) => ipcRenderer.invoke(IPC_CHANNELS.IMAGES_READ, { filePath }) as Promise<string>
  },
  runs: {
    // M5-07: modelOverride is execution-time-only and never persisted —
    // optional, so every existing caller (which passes only taskId, or
    // taskId + pipelineName) is unaffected.
    submit: (taskId: string, pipelineName = 'default', modelOverride?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_SUBMIT, taskId, pipelineName, modelOverride) as Promise<{
        runId: string
      }>,
    get: (taskId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_GET, taskId) as Promise<Run | null>,
    resolveGate: (payload: GateDecisionPayload) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_RESOLVE_GATE, payload) as Promise<boolean>,
    stop: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_STOP, { runId, projectPath }) as Promise<boolean>,
    listFiles: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_LIST_FILES, { runId, projectPath }) as Promise<RunFile[]>,
    openWork: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_OPEN_WORK, { runId, projectPath }) as Promise<void>,
    deleteWork: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_DELETE_WORK, { runId, projectPath }) as Promise<void>,
    addToProject: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_ADD_TO_PROJECT, { runId, projectPath }) as Promise<string>,
    getMessages: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_GET_MESSAGES, { runId, projectPath }) as Promise<AgentMessage[]>,
    getLatest: (projectId: string, projectPath: string, pipelineName: string, runId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_GET_LATEST, { projectId, projectPath, pipelineName, runId }) as Promise<RunWithTitle | null>,
    manualTakeover: (runId: string, step: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_MANUAL_TAKEOVER, { runId, step }) as Promise<void>,
    getActivePauses: (projectId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUN_GET_ACTIVE_PAUSES, { projectId, projectPath }) as Promise<RunPause[]>,
    getLimit: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_GET_LIMIT, { projectPath }) as Promise<number>,
    setLimit: (projectPath: string, limit: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_SET_LIMIT, { projectPath, limit }) as Promise<void>,
    // M5-02
    listMerged: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_LIST_MERGED, { projectPath }) as Promise<MergedRunSummary[]>,
    flagHeldAfterMerge: (projectPath: string, runId: string, rationale?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RUNS_FLAG_HELD_AFTER_MERGE, { projectPath, runId, rationale }) as Promise<
        HeldAfterMergeFlag
      >
  },
  starts: {
    list: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.STARTS_LIST, projectId) as Promise<AutomaticStart[]>,
    setOn: (start: AutomaticStartRef, on: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.STARTS_SET_ON, start, on) as Promise<void>,
    answer: (start: AutomaticStartRef, run: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.STARTS_ANSWER, start, run) as Promise<void>,
    renamePipeline: (projectId: string, from: string, to: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.STARTS_RENAME_PIPELINE, projectId, from, to) as Promise<void>
  },
  heldAfterMerge: {
    // M5-02: the git-blame-derived suggested path's confirm/reject UI.
    listPending: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.HELD_AFTER_MERGE_LIST_PENDING, { projectPath }) as Promise<
        PendingMergeAttributionSuggestion[]
      >,
    confirm: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.HELD_AFTER_MERGE_CONFIRM, { projectPath, id }) as Promise<void>,
    reject: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.HELD_AFTER_MERGE_REJECT, { projectPath, id }) as Promise<void>
  },
  // Post-milestone-5 rule-override display ticket.
  ruleOverrides: {
    listForRun: (projectPath: string, runId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RULE_OVERRIDES_LIST_FOR_RUN, { projectPath, runId }) as Promise<
        RuleOverride[]
      >
  },
  // M5-10: the `rewrite_skill` approval-gate queue.
  rewriteSkillProposals: {
    list: (projectPath: string, projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.REWRITE_SKILL_PROPOSALS_LIST, { projectPath, projectId }) as Promise<
        RewriteSkillProposal[]
      >,
    approve: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.REWRITE_SKILL_PROPOSALS_APPROVE, { projectPath, id }) as Promise<{ tryingAgain: boolean }>,
    reject: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.REWRITE_SKILL_PROPOSALS_REJECT, { projectPath, id }) as Promise<{ tryingAgain: boolean }>,
    onCreated: (callback: (proposal: RewriteSkillProposal) => void) => {
      const handler = (_event: unknown, proposal: RewriteSkillProposal): void => callback(proposal)
      ipcRenderer.on(IPC_CHANNELS.REWRITE_SKILL_PROPOSAL_CREATED, handler)
      return (): void => {
        ipcRenderer.removeListener(IPC_CHANNELS.REWRITE_SKILL_PROPOSAL_CREATED, handler)
      }
    }
  },
  // M5-03: effectiveness/efficiency metrics, per pipeline and per node.
  metrics: {
    getPipeline: (projectPath: string, projectId: string, pipelineName: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.METRICS_GET_PIPELINE, { projectPath, projectId, pipelineName }) as Promise<
        PipelineMetrics
      >
  },
  // M5-09: the evaluation matrix — runs a pipeline once per selected model
  // and reports quality/time/usage per model.
  evaluation: {
    run: (projectPath: string, projectId: string, pipelineName: string, models: string[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.EVALUATION_RUN, {
        projectPath,
        projectId,
        pipelineName,
        models
      }) as Promise<EvaluationRunResult>
  },
  settings: {
    setTheme: (theme: 'light' | 'dark' | 'system') =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_THEME, theme) as Promise<void>,
    getTheme: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_THEME) as Promise<'light' | 'dark' | 'system'>,
    setExperienceLevel: (level: ExperienceLevel) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_SET_EXPERIENCE_LEVEL, level) as Promise<void>,
    getExperienceLevel: () =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_EXPERIENCE_LEVEL) as Promise<ExperienceLevel | null>
  },
  providers: {
    ping: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_PING, { name }) as Promise<boolean>,
    testConnection: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_TEST_CONNECTION, { name }) as Promise<boolean>,
    listModels: (provider: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_LIST_MODELS, { provider }) as Promise<string[]>,
    listEvaluationModels: () =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_LIST_EVALUATION_MODELS) as Promise<EvaluationProviderGroup[]>,
    pingAll: () =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_PING_ALL) as Promise<ProviderStatus[]>,
    saveKey: (key: string, value: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_SAVE_KEY, { key, value }) as Promise<void>,
    hasKey: (key: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_HAS_KEY, { key }) as Promise<boolean>,
    clearKey: (key: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_CLEAR_KEY, { key }) as Promise<void>,
    getConfig: (name: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_GET_CONFIG, { name }) as Promise<ProviderConfig>,
    saveConfig: (name: string, config: ProviderConfig) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROVIDERS_SAVE_CONFIG, { name, config }) as Promise<void>,
    onStatusChanged: (callback: (statuses: ProviderStatus[]) => void) => {
      const handler = (_event: unknown, statuses: ProviderStatus[]): void => callback(statuses)
      ipcRenderer.on(IPC_CHANNELS.PROVIDERS_STATUS_CHANGED, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.PROVIDERS_STATUS_CHANGED, handler) }
    }
  },
  worktrees: {
    listSessions: (projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_LIST_SESSIONS, { projectId }) as Promise<WorktreeSession[]>,
    cleanupOrphans: (projectId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_CLEANUP_ORPHANS, { projectId, projectPath }) as Promise<void>,
    // M4-09: resolves the worktree (if any) for a specific run — used by the
    // Code screen's run-scoped route to decide worktree-vs-main-checkout.
    getForRun: (projectId: string, runId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKTREE_GET_SESSION_FOR_RUN, { projectId, runId }) as Promise<
        WorktreeSession | null
      >
  },
  pipeline: {
    load: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_LOAD, { projectPath }) as Promise<PipelineAST>,
    update: (projectPath: string, ast: PipelineAST) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_UPDATE, { projectPath, ast }) as Promise<void>,
    resolveConflict: (projectPath: string, ast: PipelineAST) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_RESOLVE_CONFLICT, { projectPath, ast }) as Promise<void>,
    getSource: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_GET_SOURCE, { projectPath }) as Promise<string>,
    saveSource: (projectPath: string, before: string, after: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_SAVE_SOURCE, { projectPath, before, after }) as Promise<SaveSourceResult>,
    onUpdated: (callback: (projectPath: string, ast: PipelineAST) => void) => {
      const handler = (_event: unknown, projectPath: string, ast: PipelineAST): void => callback(projectPath, ast)
      ipcRenderer.on(IPC_CHANNELS.PIPELINE_UPDATED, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.PIPELINE_UPDATED, handler) }
    },
    onConflict: (callback: (projectPath: string, conflict: PipelineConflict) => void) => {
      const handler = (_event: unknown, projectPath: string, conflict: PipelineConflict): void =>
        callback(projectPath, conflict)
      ipcRenderer.on(IPC_CHANNELS.PIPELINE_CONFLICT, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.PIPELINE_CONFLICT, handler) }
    },
    generateFromDescription: (projectPath: string, description: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PIPELINE_GENERATE_FROM_DESCRIPTION, {
        projectPath,
        description
      }) as Promise<GeneratePipelineResult>
  },
  waves: {
    getSteps: (runId: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WAVES_GET_STEPS, { runId, projectPath }) as Promise<WaveStep[]>,
    getSummary: (runId: string, projectPath: string, projectId: string, pipelineName: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WAVES_GET_SUMMARY, { runId, projectPath, projectId, pipelineName }) as Promise<WaveSummary>,
    getStepRunCounts: (taskId: string, stepName: string, projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WAVES_GET_STEP_RUN_COUNTS, { taskId, stepName, projectPath }) as Promise<
        StepRunCount[]
      >
  },
  exercises: {
    open: (projectPath: string, projectId: string, runId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXERCISES_OPEN, { projectPath, projectId, runId }) as Promise<RunExercise>,
    list: () => ipcRenderer.invoke(IPC_CHANNELS.EXERCISES_LIST) as Promise<RunExercise[]>,
    submit: (exerciseId: string, code: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.EXERCISES_SUBMIT, { exerciseId, code }) as Promise<ExerciseResult>,
    getXp: () => ipcRenderer.invoke(IPC_CHANNELS.EXERCISES_GET_XP) as Promise<number>
  },
  recommendations: {
    list: (projectPath: string, projectId: string, stepName?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RECOMMENDATIONS_LIST, { projectPath, projectId, stepName }) as Promise<StoredRecommendation[]>,
    dismiss: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RECOMMENDATIONS_DISMISS, { projectPath, id }) as Promise<void>,
    onReady: (callback: (data: { projectId: string }) => void) => {
      const handler = (_event: unknown, data: { projectId: string }): void => callback(data)
      ipcRenderer.on(IPC_CHANNELS.RECOMMENDATIONS_READY, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.RECOMMENDATIONS_READY, handler) }
    }
  },
  grading: {
    runNow: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GRADING_RUN_NOW, { projectPath }) as Promise<DimensionGrade[]>,
    getLatest: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GRADING_GET_LATEST, { projectPath }) as Promise<LatestGradeResult | null>,
    getHistory: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GRADING_GET_HISTORY, { projectPath }) as Promise<DimensionGradeHistory[]>
  },
  improvement: {
    listNotifications: (projectPath: string, projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.IMPROVEMENT_LIST_NOTIFICATIONS, { projectPath, projectId }) as Promise<
        ImprovementNotification[]
      >,
    dismissNotification: (projectPath: string, id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.IMPROVEMENT_DISMISS_NOTIFICATION, { projectPath, id }) as Promise<void>,
    onNotificationCreated: (callback: (notification: ImprovementNotification) => void) => {
      const handler = (_event: unknown, notification: ImprovementNotification): void => callback(notification)
      ipcRenderer.on(IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, handler)
      return (): void => {
        ipcRenderer.removeListener(IPC_CHANNELS.IMPROVEMENT_NOTIFICATION_CREATED, handler)
      }
    }
  },
  github: {
    status: () => ipcRenderer.invoke(IPC_CHANNELS.GITHUB_STATUS) as Promise<GithubStatus>,
    startDeviceFlow: () =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_START_DEVICE_FLOW) as Promise<GithubDeviceFlowStart>,
    pollDeviceFlow: (deviceCode: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_POLL_DEVICE_FLOW, { deviceCode }) as Promise<GithubDeviceFlowPollResult>,
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.GITHUB_DISCONNECT) as Promise<void>,
    connectToken: (token: string) => ipcRenderer.invoke(IPC_CHANNELS.GITHUB_CONNECT_TOKEN, { token }) as Promise<void>,
    getProjectSetup: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_GET_PROJECT_SETUP, { projectPath }) as Promise<GithubProjectSetup>,
    connectRepo: (projectPath: string, repo: string, openPullRequests: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_CONNECT_REPO, { projectPath, repo, openPullRequests }) as Promise<void>,
    createRepo: (projectPath: string, name: string, isPrivate: boolean, openPullRequests: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_CREATE_REPO, {
        projectPath,
        name,
        isPrivate,
        openPullRequests
      }) as Promise<void>,
    listIssues: (projectPath: string, filter?: GithubIssueFilter) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_LIST_ISSUES, { projectPath, filter }) as Promise<GithubIssueSummary[]>,
    listLabels: (projectPath: string) => ipcRenderer.invoke(IPC_CHANNELS.GITHUB_LIST_LABELS, { projectPath }) as Promise<string[]>,
    listPullRequests: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_LIST_PULL_REQUESTS, { projectPath }) as Promise<
        GithubPullRequestSummary[]
      >,
    getPullRequestDiff: (projectPath: string, prNumber: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_GET_PULL_REQUEST_DIFF, { projectPath, prNumber }) as Promise<
        GithubPullRequestFile[]
      >,
    listReviewComments: (projectPath: string, prNumber: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_LIST_REVIEW_COMMENTS, { projectPath, prNumber }) as Promise<GithubReviewComment[]>,
    postReviewComment: (projectPath: string, prNumber: number, comment: PostReviewCommentParams) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_POST_REVIEW_COMMENT, {
        projectPath,
        prNumber,
        comment
      }) as Promise<GithubReviewComment>,
    // `headRef` (the PR's head branch name) lets the main process record the
    // review against the run that produced the PR, same as mergePullRequest.
    submitReview: (projectPath: string, prNumber: number, review: SubmitPullRequestReviewParams, headRef?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_SUBMIT_REVIEW, { projectPath, prNumber, review, headRef }) as Promise<
        GithubReviewResult
      >,
    // M5-02: `headRef` (the PR's head branch name) is optional — pass it so
    // the main process can resolve and persist the merge SHA against the run
    // that produced the PR (see handlers.ts's GITHUB_MERGE_PULL_REQUEST).
    mergePullRequest: (projectPath: string, prNumber: number, params?: MergePullRequestParams, headRef?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_MERGE_PULL_REQUEST, { projectPath, prNumber, params, headRef }) as Promise<
        GithubMergeResult
      >,
    getCheckRuns: (projectPath: string, ref: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_GET_CHECK_RUNS, { projectPath, ref }) as Promise<GithubCheckRun[]>,
    getDeploymentStatuses: (projectPath: string, ref: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_GET_DEPLOYMENT_STATUSES, { projectPath, ref }) as Promise<
        GithubDeploymentStatus[]
      >,
    getPullRequestChecksSummary: (projectPath: string, prNumber: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_GET_PULL_REQUEST_CHECKS_SUMMARY, {
        projectPath,
        prNumber
      }) as Promise<GithubPullRequestChecksSummary>,
    generateComprehensionQuestion: (projectPath: string, prNumber: number, prTitle: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_GENERATE_PR_COMPREHENSION_QUESTION, {
        projectPath,
        prNumber,
        prTitle
      }) as Promise<GeneratePrComprehensionQuestionResult>,
    checkComprehensionAnswer: (questionId: string, choiceId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.GITHUB_CHECK_PR_COMPREHENSION_ANSWER, {
        questionId,
        choiceId
      }) as Promise<CheckPrComprehensionAnswerResult>
  },
  techDebt: {
    get: (projectPath: string) => ipcRenderer.invoke(IPC_CHANNELS.TECH_DEBT_GET, { projectPath }) as Promise<TechDebt>,
    check: (projectPath: string) => ipcRenderer.invoke(IPC_CHANNELS.TECH_DEBT_CHECK, { projectPath }) as Promise<TechDebt>,
    getTooling: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TECH_DEBT_GET_TOOLING, { projectPath }) as Promise<ToolingConfig>,
    saveTooling: (projectPath: string, config: ToolingConfig) =>
      ipcRenderer.invoke(IPC_CHANNELS.TECH_DEBT_SAVE_TOOLING, { projectPath, config }) as Promise<void>
  },
  app: {
    getVersion: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_VERSION) as Promise<string>,
    getSystem: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_SYSTEM) as Promise<string>
  },
  rules: {
    draftFromText: (nodeId: string, sentence: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.RULES_DRAFT_FROM_TEXT, { nodeId, sentence }) as Promise<RuleDraft>
  },
  updater: {
    check: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK) as Promise<UpdateCheckResult>,
    download: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DOWNLOAD) as Promise<void>,
    install: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_INSTALL) as Promise<void>,
    onDownloaded: (callback: () => void) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC_CHANNELS.UPDATE_DOWNLOADED, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_DOWNLOADED, listener)
    }
  },
  authorizedTargets: {
    get: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.AUTHORIZED_TARGETS_GET, projectId) as Promise<AuthorizedTargetsState>,
    save: (projectId: string, list: AuthorizedTargetsInput) => ipcRenderer.invoke(IPC_CHANNELS.AUTHORIZED_TARGETS_SAVE, projectId, list) as Promise<AuthorizedTargets>
  },
  vault: {
    ...(Object.fromEntries(VAULT_METHODS.map((method) => [method, (...args: unknown[]) => ipcRenderer.invoke(IPC_CHANNELS.VAULT_CALL, method, ...args)])) as unknown as VaultApi),
    onChange: (callback: () => void) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC_CHANNELS.VAULT_CHANGED, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.VAULT_CHANGED, listener)
      }
    }
  },
  schematics: Object.fromEntries(SCHEMATIC_METHODS.map((method) => [method, (...args: unknown[]) => ipcRenderer.invoke(IPC_CHANNELS.SCHEMATIC_CALL, method, ...args)])) as unknown as SchematicsApi,
  board: Object.fromEntries(BOARD_METHODS.map((method) => [method, (...args: unknown[]) => ipcRenderer.invoke(IPC_CHANNELS.BOARD_CALL, method, ...args)])) as unknown as BoardApi,
  captures: {
    ...(Object.fromEntries(CAPTURE_METHODS.map((method) => [method, (...args: unknown[]) => ipcRenderer.invoke(IPC_CHANNELS.CAPTURE_CALL, method, ...args)])) as unknown as CapturesApi),
    onProgress: (callback: (progress: CaptureProgress) => void) => {
      const listener = (_event: unknown, progress: CaptureProgress): void => callback(progress)
      ipcRenderer.on(IPC_CHANNELS.CAPTURE_PROGRESS, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.CAPTURE_PROGRESS, listener)
      }
    }
  },
  runSpace: {
    get: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_GET, projectId) as Promise<RunSpaceState>,
    saveLimits: (projectId: string, limits: RunSpaceLimits) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_SAVE_LIMITS, projectId, limits) as Promise<void>,
    start: (projectId: string, start: RunSpaceStart) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_START, projectId, start) as Promise<void>,
    stop: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_STOP, projectId) as Promise<void>,
    setUp: (projectId: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_SET_UP, projectId) as Promise<void>,
    record: (projectId: string, id: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_RECORD, projectId, id) as Promise<RunSpaceRecord>,
    saveSnapshot: (projectId: string, name: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_SNAPSHOT, projectId, 'save', name) as Promise<SnapshotInfo>,
    compareSnapshot: (projectId: string, name: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_SNAPSHOT, projectId, 'compare', name) as Promise<SnapshotChanges>,
    restoreSnapshot: (projectId: string, name: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_SNAPSHOT, projectId, 'restore', name) as Promise<SnapshotChanges>,
    deleteSnapshot: (projectId: string, name: string) => ipcRenderer.invoke(IPC_CHANNELS.RUN_SPACE_SNAPSHOT, projectId, 'delete', name) as Promise<void>,
    onEvent: (callback: (projectId: string, event: RunSpaceEvent) => void) => {
      const listener = (_event: unknown, projectId: string, event: RunSpaceEvent): void => callback(projectId, event)
      ipcRenderer.on(IPC_CHANNELS.RUN_SPACE_EVENT, listener)
      return () => {
        ipcRenderer.removeListener(IPC_CHANNELS.RUN_SPACE_EVENT, listener)
      }
    }
  },
  toolLessons: {
    progress: () => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LESSONS_PROGRESS) as Promise<ToolLessonProgress[]>,
    save: (lessonId: string, stepsDone: number, finished: boolean) => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LESSONS_SAVE, lessonId, stepsDone, finished) as Promise<void>,
    practice: (projectId: string, lessonId: string) => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LESSONS_PRACTICE, projectId, lessonId) as Promise<string>
  },
  toolLibrary: {
    list: (kind: string, projectId?: string) => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_LIST, kind, projectId) as Promise<LibraryContents>,
    create: (projectId: string | undefined, place: OwnPlace, entry: NewEntry) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_CREATE, projectId, place, entry) as Promise<LibraryEntry>,
    change: (projectId: string | undefined, entry: LibraryEntry) => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_CHANGE, projectId, entry) as Promise<LibraryEntry>,
    approve: (projectId: string | undefined, entry: LibraryEntry) => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_APPROVE, projectId, entry) as Promise<LibraryEntry>,
    copy: (projectId: string | undefined, from: EntryRef, to: OwnPlace) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_COPY, projectId, from, to) as Promise<LibraryEntry>,
    importFile: (projectId: string | undefined, kind: string, place: OwnPlace) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_IMPORT, projectId, kind, place) as Promise<LibraryEntry | ForeignEntries | null>,
    exportFile: (projectId: string | undefined, entry: EntryRef) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_EXPORT, projectId, entry) as Promise<string | null>,
    findUses: (projectId: string | undefined, entry: EntryRef) => ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_FIND_USES, projectId, entry) as Promise<UsesFound>,
    updateDesigns: (projectId: string | undefined, entry: EntryRef, seen: string, designs: LibraryUse[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_UPDATE_DESIGNS, projectId, entry, seen, designs) as Promise<void>,
    delete: (projectId: string | undefined, entry: EntryRef, evenIfUsed?: boolean) =>
      ipcRenderer.invoke(IPC_CHANNELS.TOOL_LIBRARY_DELETE, projectId, entry, evenIfUsed) as Promise<UsesFound | null>
  },
  library: {
    listItems: (kind?: LibraryItemKind) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_ITEMS, { kind }) as Promise<LibraryItem[]>,
    getItem: (id: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_ITEM, { id }) as Promise<LibraryItem | null>,
    createItem: (input: CreateLibraryItemInput) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_CREATE_ITEM, { input }) as Promise<LibraryItem>,
    updateItem: (id: string, content: string, version: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_UPDATE_ITEM, { id, content, version }) as Promise<LibraryItem>,
    listProjects: (itemId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_PROJECTS, { itemId }) as Promise<LibraryItemInProject[]>,
    takeNewVersion: (projectPath: string, copy: LocalLibraryCopy, version: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_TAKE_NEW_VERSION, { projectPath, copy, version }) as Promise<LocalLibraryCopy>,
    listLocalCopies: (projectPath: string, kind?: LibraryItemKind) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_LIST_LOCAL_COPIES, { projectPath, kind }) as Promise<
        LocalLibraryCopy[]
      >,
    getLocalCopy: (projectPath: string, copyId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_LOCAL_COPY, { projectPath, copyId }) as Promise<
        LocalLibraryCopy | null
      >,
    copyItemIntoProject: (projectPath: string, itemId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_COPY_ITEM_INTO_PROJECT, {
        projectPath,
        itemId
      }) as Promise<LocalLibraryCopy>,
    updateLocalCopy: (projectPath: string, copyId: string, content: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_UPDATE_LOCAL_COPY, {
        projectPath,
        copyId,
        content
      }) as Promise<LocalLibraryCopy>,
    publishLocalCopyBack: (projectPath: string, copyId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_PUBLISH_LOCAL_COPY_BACK, {
        projectPath,
        copyId
      }) as Promise<{ item: LibraryItem; copy: LocalLibraryCopy }>,
    pickImportDirectory: () =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_PICK_IMPORT_DIRECTORY) as Promise<string | null>,
    importClaudeDirectory: (dirPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_IMPORT_CLAUDE_DIRECTORY, { dirPath }) as Promise<
        ConfigImportDraft[]
      >,
    importCursorDirectory: (dirPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_IMPORT_CURSOR_DIRECTORY, { dirPath }) as Promise<
        ConfigImportDraft[]
      >,
    commitImport: (items: ConfigImportCommitInput[], targetProjectPath?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_COMMIT_IMPORT, { items, targetProjectPath }) as Promise<
        ConfigImportCommitResult
      >,
    suggestContent: (kind: LibraryItemKind, currentContent: string, instruction: string, projectPath?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_SUGGEST_CONTENT, {
        kind,
        currentContent,
        instruction,
        projectPath
      }) as Promise<SuggestLibraryContentResult>
  },
  terminal: {
    open: (cwd: string, cols?: number, rows?: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_OPEN, { cwd, cols, rows }) as Promise<TerminalOpenResult>,
    write: (sessionId: string, data: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_WRITE, { sessionId, data }) as Promise<void>,
    resize: (sessionId: string, cols: number, rows: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_RESIZE, { sessionId, cols, rows }) as Promise<void>,
    close: (sessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TERMINAL_CLOSE, { sessionId }) as Promise<void>,
    onData: (callback: (event: TerminalDataEvent) => void) => {
      const handler = (_event: unknown, payload: TerminalDataEvent): void => callback(payload)
      ipcRenderer.on(IPC_CHANNELS.TERMINAL_DATA, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.TERMINAL_DATA, handler) }
    },
    onExit: (callback: (event: TerminalExitEvent) => void) => {
      const handler = (_event: unknown, payload: TerminalExitEvent): void => callback(payload)
      ipcRenderer.on(IPC_CHANNELS.TERMINAL_EXIT, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.TERMINAL_EXIT, handler) }
    }
  },
  // M4-05: general file operations for the in-app code editor, scoped to a
  // worktree/checkout root path — see `src/main/files/file-service.ts`.
  files: {
    list: (rootPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_LIST, { rootPath }) as Promise<FileTreeNode[]>,
    read: (rootPath: string, path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_READ, { rootPath, path }) as Promise<FileReadResult>,
    readAtHead: (rootPath: string, path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_READ_AT_HEAD, { rootPath, path }) as Promise<FileHeadReadResult>,
    write: (rootPath: string, path: string, content: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_WRITE, { rootPath, path, content }) as Promise<void>,
    create: (rootPath: string, path: string, kind: FileCreateKind) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_CREATE, { rootPath, path, kind }) as Promise<void>,
    delete: (rootPath: string, path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_DELETE, { rootPath, path }) as Promise<void>,
    rename: (rootPath: string, oldPath: string, newPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_RENAME, { rootPath, oldPath, newPath }) as Promise<void>,
    watch: (rootPath: string, path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_WATCH, { rootPath, path }) as Promise<void>,
    unwatch: (rootPath: string, path: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.FILES_UNWATCH, { rootPath, path }) as Promise<void>,
    onChanged: (callback: (event: FileChangedEvent) => void) => {
      const handler = (_event: unknown, payload: FileChangedEvent): void => callback(payload)
      ipcRenderer.on(IPC_CHANNELS.FILES_CHANGED, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.FILES_CHANGED, handler) }
    }
  },
  // M4-08: dev-server stdout/stderr streaming for the Code pane's Logs view
  // — see `src/main/worktree/dev-server.ts`.
  devServer: {
    getOutput: (worktreeSessionId: string) =>
      ipcRenderer
        .invoke(IPC_CHANNELS.DEV_SERVER_GET_OUTPUT, { worktreeSessionId })
        .then((chunks: Array<{ stream: 'stdout' | 'stderr'; data: string; at: number }>) =>
          chunks.map((c) => ({ worktreeSessionId, ...c }))
        ) as Promise<DevServerOutputEvent[]>,
    watch: (worktreeSessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DEV_SERVER_WATCH, { worktreeSessionId }) as Promise<void>,
    unwatch: (worktreeSessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DEV_SERVER_UNWATCH, { worktreeSessionId }) as Promise<void>,
    onData: (callback: (event: DevServerOutputEvent) => void) => {
      const handler = (_event: unknown, payload: DevServerOutputEvent): void => callback(payload)
      ipcRenderer.on(IPC_CHANNELS.DEV_SERVER_DATA, handler)
      return (): void => { ipcRenderer.removeListener(IPC_CHANNELS.DEV_SERVER_DATA, handler) }
    },
    // M4-07: live-preview pane's status query.
    getStatus: (projectPath: string, worktreeSessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DEV_SERVER_GET_STATUS, { projectPath, worktreeSessionId }) as Promise<
        DevServerStatus | null
      >,
    // QA fix round: the Preview pane's actual Start/Stop control.
    start: (projectPath: string, worktreeSessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DEV_SERVER_START, { projectPath, worktreeSessionId }) as Promise<
        DevServerStartResult
      >,
    stop: (projectPath: string, worktreeSessionId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DEV_SERVER_STOP, { projectPath, worktreeSessionId }) as Promise<void>,
    hasStartScript: (projectPath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.DEV_SERVER_HAS_START_SCRIPT, { projectPath }) as Promise<boolean>
  },
  // Milestone 6 Phase 2 — courses (M6-04/M6-05/M6-06/M6-07).
  courses: {
    create: (title: string) => ipcRenderer.invoke(IPC_CHANNELS.COURSES_CREATE, { title }) as Promise<string>,
    copy: (courseId: string) => ipcRenderer.invoke(IPC_CHANNELS.COURSES_COPY, { courseId }) as Promise<string>,
    update: (courseId: string, details: { title: string; description: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_UPDATE, { courseId, details }) as Promise<void>,
    delete: (courseId: string) => ipcRenderer.invoke(IPC_CHANNELS.COURSES_DELETE, { courseId }) as Promise<void>,
    export: (courseId: string, filePath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_EXPORT, { courseId, filePath }) as Promise<CourseExportResult>,
    import: (filePath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_IMPORT, { filePath }) as Promise<CourseImportResult>,
    commandsToAllow: (courseId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_COMMANDS_TO_ALLOW, { courseId }) as Promise<CourseCommand[]>,
    allowCommands: (courseId: string, commands: CourseCommand[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_ALLOW_COMMANDS, { courseId, commands }) as Promise<void>,
    get: (courseId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_GET, { courseId }) as Promise<CourseSummary | null>,
    setDefaultTutorRulesRef: (courseId: string, ruleSetId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_SET_DEFAULT_TUTOR_RULES_REF, {
        courseId,
        ruleSetId
      }) as Promise<void>,
    getGraph: (courseId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_GET_GRAPH, { courseId }) as Promise<LessonGraph>,
    saveGraph: (courseId: string, nodes: LessonGraphNode[], edges: LessonGraphEdge[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_SAVE_GRAPH, { courseId, nodes, edges }) as Promise<void>,
    deleteLesson: (lessonId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_DELETE_LESSON, { lessonId }) as Promise<void>,
    setSandboxMode: (courseId: string, sandboxMode: CourseSandboxMode) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_SET_SANDBOX_MODE, { courseId, sandboxMode }) as Promise<void>,
    getTrackDefinitions: (courseId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_GET_TRACK_DEFINITIONS, { courseId }) as Promise<
        CourseTrackDefinition[]
      >,
    saveTrackDefinitions: (courseId: string, tracks: CourseTrackDefinition[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_SAVE_TRACK_DEFINITIONS, { courseId, tracks }) as Promise<void>,
    // Milestone 6 Phase 5 (final) — M6-14 course list/player.
    list: () => ipcRenderer.invoke(IPC_CHANNELS.COURSES_LIST) as Promise<LearnerCourseSummary[]>,
    getSidebar: (courseId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_GET_SIDEBAR, { courseId }) as Promise<PlayerSidebar>,
    chooseTrack: (courseId: string, trackName: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_CHOOSE_TRACK, { courseId, trackName }) as Promise<void>,
    completeLesson: (courseId: string, lessonId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_COMPLETE_LESSON, { courseId, lessonId }) as Promise<void>,
    getEnrollment: (courseId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_GET_ENROLLMENT, { courseId }) as Promise<EnrollmentState>,
    setRealProject: (courseId: string, projectId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.COURSES_SET_REAL_PROJECT, { courseId, projectId }) as Promise<void>,
    openExportDialog: (title: string) => ipcRenderer.invoke(IPC_CHANNELS.DIALOG_SAVE_COURSE_FILE, { title }) as Promise<string | null>,
    openImportDialog: () => ipcRenderer.invoke(IPC_CHANNELS.DIALOG_OPEN_COURSE_FILE) as Promise<string | null>
  },
  tutorRules: {
    get: (ruleSetId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TUTOR_RULES_GET, { ruleSetId }) as Promise<TutorRule[] | null>,
    save: (ruleSetId: string, rules: TutorRuleInput[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.TUTOR_RULES_SAVE, { ruleSetId, rules }) as Promise<void>,
    checkFileWrite: (lessonId: string, filePath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.TUTOR_RULES_CHECK_FILE_WRITE, {
        lessonId,
        filePath
      }) as Promise<TutorFileWriteCheckResult>
  },
  lessonContent: {
    listBlocks: (lessonId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LESSON_CONTENT_LIST_BLOCKS, { lessonId }) as Promise<LessonBlock[]>,
    saveBlocks: (lessonId: string, blocks: LessonBlockInput[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.LESSON_CONTENT_SAVE_BLOCKS, { lessonId, blocks }) as Promise<void>,
    generateFromDescription: (description: string, audience?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LESSON_CONTENT_GENERATE_FROM_DESCRIPTION, {
        description,
        audience
      }) as Promise<GenerateLessonContentResult>,
    gradeOpenEnded: (questionId: string, learnerResponse: string, model?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LESSON_CONTENT_GRADE_OPEN_ENDED, {
        questionId,
        learnerResponse,
        model
      }) as Promise<GradeOpenEndedQuizResponseResult>
  },
  lessonActivity: {
    list: (lessonId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LESSON_ACTIVITY_LIST, { lessonId }) as Promise<LessonActivityEntry[]>,
    recordAsk: (lessonId: string, text: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.LESSON_ACTIVITY_RECORD_ASK, { lessonId, text }) as Promise<LessonActivityEntry>
  },
  tutorAgent: {
    invokeFileWrite: (params: {
      lessonId: string
      learnerAsk: string
      sandboxDir: string
      courseDefaultRulesRef: string | null
      lessonRulesRef: string | null | undefined
      attempt: TutorWriteAttempt
    }) => ipcRenderer.invoke(IPC_CHANNELS.TUTOR_AGENT_INVOKE_FILE_WRITE, params) as Promise<TutorActionOutcome>
  },
  codeTask: {
    listStages: (lessonId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CODE_TASK_LIST_STAGES, { lessonId }) as Promise<CodeTaskStageSummary[]>,
    saveStages: (lessonId: string, stages: CodeTaskStageInput[]) =>
      ipcRenderer.invoke(IPC_CHANNELS.CODE_TASK_SAVE_STAGES, { lessonId, stages }) as Promise<
        CodeTaskStageSummary[]
      >,
    dryRunStage: (stageId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CODE_TASK_DRY_RUN_STAGE, { stageId }) as Promise<CodeTaskCheckRunResult>,
    submitStage: (stageId: string, learnerFiles?: Array<{ path: string; content: string }>) =>
      ipcRenderer.invoke(IPC_CHANNELS.CODE_TASK_SUBMIT_STAGE, { stageId, learnerFiles }) as Promise<
        CodeTaskCheckRunResult
      >,
    getFiles: (stageId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CODE_TASK_GET_FILES, { stageId }) as Promise<CodeTaskFiles>,
    saveFiles: (stageId: string, files: CodeTaskFiles) =>
      ipcRenderer.invoke(IPC_CHANNELS.CODE_TASK_SAVE_FILES, { stageId, files }) as Promise<void>
  }
}

// Use `contextBridge` APIs to expose Electron APIs to renderer
// only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('shopfloor', shopfloorAPI)
  } catch {
    // contextBridge setup error — silent in production
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.shopfloor = shopfloorAPI
}

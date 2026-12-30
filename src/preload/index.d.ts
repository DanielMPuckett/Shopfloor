import type { ToolLessonProgress } from '@shared/ipc-types'
import type { AuthorizedTargets, AuthorizedTargetsInput, AuthorizedTargetsState } from '@shared/authorized-targets'
import type { RunSpaceLimits, RunSpaceEvent, RunSpaceRecord, RunSpaceStart, RunSpaceState, SnapshotChanges, SnapshotInfo } from '@shared/run-space'
import type { BoardApi } from '@shared/board'
import type { CaptureProgress, CapturesApi } from '@shared/captures'
import type { SchematicsApi } from '@shared/schematics'
import type { VaultApi } from '@shared/vault'
import type { EntryRef, ForeignEntries, LibraryContents, LibraryEntry, LibraryUse, NewEntry, OwnPlace, UsesFound } from '@shared/library/kinds'
import type { McpServerDefinition } from '@shared/pipeline-types'
import type { ToolServerTool } from '@shared/tool-servers'
import type { ProjectFacts, ProjectSetup } from '@shared/starter-pipelines'
import { ElectronAPI } from '@electron-toolkit/preload'
import type { Project, Task, TaskChanges, TaskImage, AttachItemInput, OpenedItem, Run, RunFile, RunWithTitle, WorktreeSession, ProviderStatus, ProviderConfig, EvaluationProviderGroup, WaveStep, WaveSummary, StepRunCount, TechDebt, RunExercise, ExerciseResult, StoredRecommendation, GithubStatus, GithubProjectSetup, GithubDeviceFlowStart, GithubDeviceFlowPollResult, AgentMessage, GithubIssueFilter, GithubIssueSummary, GithubPullRequestSummary, GithubPullRequestFile, PostReviewCommentParams, GithubReviewComment, SubmitPullRequestReviewParams, GithubReviewResult, MergePullRequestParams, GithubMergeResult, GithubCheckRun, GithubDeploymentStatus, GithubPullRequestChecksSummary, GeneratePrComprehensionQuestionResult, CheckPrComprehensionAnswerResult, ToolingConfig, GateDecisionPayload, DimensionGrade, LatestGradeResult, ImprovementNotification, DimensionGradeHistory, UpdateCheckResult, LibraryItem, LibraryItemKind, LibraryItemInProject, LocalLibraryCopy, CreateLibraryItemInput, GeneratePipelineResult, ConfigImportDraft, ConfigImportCommitInput, ConfigImportCommitResult, ExperienceLevel, SuggestLibraryContentResult, RunPause, AutomaticStart, AutomaticStartRef, TerminalOpenResult, TerminalDataEvent, TerminalExitEvent, FileTreeNode, FileReadResult, FileHeadReadResult, FileCreateKind, FileChangedEvent, DevServerOutputEvent, DevServerStatus, DevServerStartResult, MergedRunSummary, HeldAfterMergeFlag, PendingMergeAttributionSuggestion, RewriteSkillProposal, PipelineMetrics, EvaluationRunResult, RuleOverride, CourseImportResult, CourseCommand, CourseExportResult, CourseSummary, LessonGraph, LessonGraphNode, LessonGraphEdge, TutorRule, TutorRuleInput, TutorFileWriteCheckResult, LessonBlock, LessonBlockInput, LessonActivityEntry, TutorWriteAttempt, TutorActionOutcome, CodeTaskStageInput, CodeTaskStageSummary, CodeTaskCheckRunResult, CodeTaskFiles, CourseSandboxMode, CourseTrackDefinition, GenerateLessonContentResult, GradeOpenEndedQuizResponseResult, LearnerCourseSummary, PlayerSidebar, EnrollmentState } from '../shared/ipc-types'
import type { PipelineAST, PipelineConflict, Rule, RuleDraft, SaveSourceResult } from '../shared/pipeline-types'

declare global {
  interface Window {
    electron: ElectronAPI
    shopfloor: {
      projects: {
        register: (path: string) => Promise<Project>
        list: () => Promise<Project[]>
        openDialog: () => Promise<Project | null>
        clone: (repoUrl: string) => Promise<Project>
        /** Makes the project that shows how tools work together, with its task. */
        createSample: (model: string) => Promise<{ project: Project; taskId: string }>
        createPractice: () => Promise<Project>
        createNew: (name: string) => Promise<Project>
        getFacts: (projectPath: string) => Promise<ProjectFacts>
        createYaml: (projectPath: string, config: ProjectSetup) => Promise<void>
      }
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
        ) => Promise<Task>
        list: (projectId: string) => Promise<Task[]>
        update: (projectPath: string, taskId: string, changes: TaskChanges) => Promise<Task>
        /** Only one that never ran. */
        delete: (projectPath: string, taskId: string) => Promise<void>
        getImages: (taskId: string) => Promise<TaskImage[]>
        attachItem: (input: AttachItemInput) => Promise<{ taskId: string; itemId: string }>
        /** One attached item with its content, or without `itemId` the task itself with everything attached. */
        getItem: (projectId: string, taskId: string, itemId?: string) => Promise<OpenedItem | null>
      }
      toolServers: {
        list: (projectPath: string) => Promise<Record<string, McpServerDefinition>>
        save: (projectPath: string, name: string, definition: McpServerDefinition) => Promise<Record<string, McpServerDefinition>>
        remove: (projectPath: string, name: string) => Promise<Record<string, McpServerDefinition>>
        /** Starts the server, and returns the tools it has. */
        test: (projectPath: string, name: string, definition: McpServerDefinition) => Promise<ToolServerTool[]>
      }
      images: {
        /** An image that a task or a step has stored, as a data URL. */
        read: (filePath: string) => Promise<string>
      }
      runs: {
        submit: (taskId: string, pipelineName?: string, modelOverride?: string) => Promise<{ runId: string }>
        get: (taskId: string) => Promise<Run | null>
        resolveGate: (payload: GateDecisionPayload) => Promise<boolean>
        /** Stops a running or queued run. Resolves to false if it had already ended. */
        stop: (runId: string, projectPath: string) => Promise<boolean>
        /** The files a run's branch adds, changes or deletes. */
        listFiles: (runId: string, projectPath: string) => Promise<RunFile[]>
        openWork: (runId: string, projectPath: string) => Promise<void>
        deleteWork: (runId: string, projectPath: string) => Promise<void>
        /** Merges a finished run's work into the project. Resolves to the branch it was added to. */
        addToProject: (runId: string, projectPath: string) => Promise<string>
        /** The pipeline's run that is going, or else its latest. With `runId`, that run. */
        /** What the steps of a run reported, oldest first. */
        getMessages: (runId: string, projectPath: string) => Promise<AgentMessage[]>
        getLatest: (projectId: string, projectPath: string, pipelineName: string, runId?: string) => Promise<RunWithTitle | null>
        /** Pauses a step, by name, for a person to do. One that is running is interrupted. */
        manualTakeover: (runId: string, step: string) => Promise<void>
        getActivePauses: (projectId: string, projectPath: string) => Promise<RunPause[]>
        getLimit: (projectPath: string) => Promise<number>
        setLimit: (projectPath: string, limit: number) => Promise<void>
        listMerged: (projectPath: string) => Promise<MergedRunSummary[]>
        flagHeldAfterMerge: (projectPath: string, runId: string, rationale?: string) => Promise<HeldAfterMergeFlag>
      }
      starts: {
        /** The project's automatic starts that are turned on, on this computer. */
        list: (projectId: string) => Promise<AutomaticStart[]>
        setOn: (start: AutomaticStartRef, on: boolean) => Promise<void>
        /** Runs or skips what was missed, and clears a problem. */
        answer: (start: AutomaticStartRef, run: boolean) => Promise<void>
        renamePipeline: (projectId: string, from: string, to: string) => Promise<void>
      }
      heldAfterMerge: {
        listPending: (projectPath: string) => Promise<PendingMergeAttributionSuggestion[]>
        confirm: (projectPath: string, id: string) => Promise<void>
        reject: (projectPath: string, id: string) => Promise<void>
      }
      // Post-milestone-5 rule-override display ticket.
      ruleOverrides: {
        listForRun: (projectPath: string, runId: string) => Promise<RuleOverride[]>
      }
      // M5-10: the `rewrite_skill` approval-gate queue.
      rewriteSkillProposals: {
        list: (projectPath: string, projectId: string) => Promise<RewriteSkillProposal[]>
        approve: (projectPath: string, id: string) => Promise<{ tryingAgain: boolean }>
        reject: (projectPath: string, id: string) => Promise<{ tryingAgain: boolean }>
        onCreated: (callback: (proposal: RewriteSkillProposal) => void) => () => void
      }
      metrics: {
        getPipeline: (projectPath: string, projectId: string, pipelineName: string) => Promise<PipelineMetrics>
      }
      // M5-09: the evaluation matrix — runs a pipeline once per selected
      // model and reports quality/time/usage per model.
      evaluation: {
        run: (
          projectPath: string,
          projectId: string,
          pipelineName: string,
          models: string[]
        ) => Promise<EvaluationRunResult>
      }
      settings: {
        setTheme: (theme: 'light' | 'dark' | 'system') => Promise<void>
        getTheme: () => Promise<'light' | 'dark' | 'system'>
        setExperienceLevel: (level: ExperienceLevel) => Promise<void>
        getExperienceLevel: () => Promise<ExperienceLevel | null>
      }
      providers: {
        ping: (name: string) => Promise<boolean>
        testConnection: (name: string) => Promise<boolean>
        listModels: (provider: string) => Promise<string[]>
        listEvaluationModels: () => Promise<EvaluationProviderGroup[]>
        pingAll: () => Promise<ProviderStatus[]>
        saveKey: (key: string, value: string) => Promise<void>
        hasKey: (key: string) => Promise<boolean>
        clearKey: (key: string) => Promise<void>
        getConfig: (name: string) => Promise<ProviderConfig>
        saveConfig: (name: string, config: ProviderConfig) => Promise<void>
        onStatusChanged: (callback: (statuses: ProviderStatus[]) => void) => () => void
      }
      worktrees: {
        listSessions: (projectId: string) => Promise<WorktreeSession[]>
        cleanupOrphans: (projectId: string, projectPath: string) => Promise<void>
        getForRun: (projectId: string, runId: string) => Promise<WorktreeSession | null>
      }
      pipeline: {
        load: (projectPath: string) => Promise<PipelineAST>
        update: (projectPath: string, ast: PipelineAST) => Promise<void>
        resolveConflict: (projectPath: string, ast: PipelineAST) => Promise<void>
        getSource: (projectPath: string) => Promise<string>
        /** `before` is the text the edit started from; the save is refused if the file has changed since. */
        saveSource: (projectPath: string, before: string, after: string) => Promise<SaveSourceResult>
        onUpdated: (callback: (projectPath: string, ast: PipelineAST) => void) => () => void
        onConflict: (callback: (projectPath: string, conflict: PipelineConflict) => void) => () => void
        generateFromDescription: (projectPath: string, description: string) => Promise<GeneratePipelineResult>
      }
      waves: {
        getSteps: (runId: string, projectPath: string) => Promise<WaveStep[]>
        getSummary: (runId: string, projectPath: string, projectId: string, pipelineName: string) => Promise<WaveSummary>
        getStepRunCounts: (taskId: string, stepName: string, projectPath: string) => Promise<StepRunCount[]>
      }
      exercises: {
        /** The exercise of a run. A model writes it the first time. */
        open: (projectPath: string, projectId: string, runId: string) => Promise<RunExercise>
        list: () => Promise<RunExercise[]>
        submit: (exerciseId: string, code: string) => Promise<ExerciseResult>
        getXp: () => Promise<number>
      }
      recommendations: {
        list: (projectPath: string, projectId: string, stepName?: string) => Promise<StoredRecommendation[]>
        dismiss: (projectPath: string, id: string) => Promise<void>
        onReady: (callback: (data: { projectId: string }) => void) => () => void
      }
      grading: {
        runNow: (projectPath: string) => Promise<DimensionGrade[]>
        getLatest: (projectPath: string) => Promise<LatestGradeResult | null>
        getHistory: (projectPath: string) => Promise<DimensionGradeHistory[]>
      }
      improvement: {
        listNotifications: (projectPath: string, projectId: string) => Promise<ImprovementNotification[]>
        dismissNotification: (projectPath: string, id: string) => Promise<void>
        onNotificationCreated: (callback: (notification: ImprovementNotification) => void) => () => void
      }
      github: {
        status: () => Promise<GithubStatus>
        startDeviceFlow: () => Promise<GithubDeviceFlowStart>
        pollDeviceFlow: (deviceCode: string) => Promise<GithubDeviceFlowPollResult>
        disconnect: () => Promise<void>
        connectToken: (token: string) => Promise<void>
        getProjectSetup: (projectPath: string) => Promise<GithubProjectSetup>
        connectRepo: (projectPath: string, repo: string, openPullRequests: boolean) => Promise<void>
        createRepo: (projectPath: string, name: string, isPrivate: boolean, openPullRequests: boolean) => Promise<void>
        listIssues: (projectPath: string, filter?: GithubIssueFilter) => Promise<GithubIssueSummary[]>
        listLabels: (projectPath: string) => Promise<string[]>
        listPullRequests: (projectPath: string) => Promise<GithubPullRequestSummary[]>
        getPullRequestDiff: (projectPath: string, prNumber: number) => Promise<GithubPullRequestFile[]>
        listReviewComments: (projectPath: string, prNumber: number) => Promise<GithubReviewComment[]>
        postReviewComment: (
          projectPath: string,
          prNumber: number,
          comment: PostReviewCommentParams
        ) => Promise<GithubReviewComment>
        submitReview: (
          projectPath: string,
          prNumber: number,
          review: SubmitPullRequestReviewParams,
          headRef?: string
        ) => Promise<GithubReviewResult>
        mergePullRequest: (
          projectPath: string,
          prNumber: number,
          params?: MergePullRequestParams,
          headRef?: string
        ) => Promise<GithubMergeResult>
        getCheckRuns: (projectPath: string, ref: string) => Promise<GithubCheckRun[]>
        getDeploymentStatuses: (projectPath: string, ref: string) => Promise<GithubDeploymentStatus[]>
        getPullRequestChecksSummary: (
          projectPath: string,
          prNumber: number
        ) => Promise<GithubPullRequestChecksSummary>
        generateComprehensionQuestion: (
          projectPath: string,
          prNumber: number,
          prTitle: string
        ) => Promise<GeneratePrComprehensionQuestionResult>
        checkComprehensionAnswer: (
          questionId: string,
          choiceId: string
        ) => Promise<CheckPrComprehensionAnswerResult>
      }
      techDebt: {
        get: (projectPath: string) => Promise<TechDebt>
        check: (projectPath: string) => Promise<TechDebt>
        getTooling: (projectPath: string) => Promise<ToolingConfig>
        saveTooling: (projectPath: string, config: ToolingConfig) => Promise<void>
      }
      app: {
        getVersion: () => Promise<string>
        getSystem: () => Promise<string>
      }
      rules: {
        draftFromText: (nodeId: string, sentence: string) => Promise<RuleDraft>
      }
      updater: {
        check: () => Promise<UpdateCheckResult>
        download: () => Promise<void>
        install: () => Promise<void>
        onDownloaded: (callback: () => void) => () => void
      }
      /** What users add to the tools (ADR-020). `projectId` is the project whose own library is meant too. */
      /** What the project's security tools may work on. */
      authorizedTargets: {
        get: (projectId: string) => Promise<AuthorizedTargetsState>
        save: (projectId: string, list: AuthorizedTargetsInput) => Promise<AuthorizedTargets>
      }
      /** The Password and secrets vault, for all projects. */
      vault: VaultApi & {
        /** Called when it opens or locks, and when something in it changed. */
        onChange: (callback: () => void) => () => void
      }
      /** The Schematic editor's files. */
      schematics: SchematicsApi
      /** The stages and fields of a project's Board. */
      board: BoardApi
      /** The Packet analyzer's captures. */
      captures: CapturesApi & { onProgress: (callback: (progress: CaptureProgress) => void) => () => void }
      /** The Isolated run space of a project. */
      runSpace: {
        get: (projectId: string) => Promise<RunSpaceState>
        saveLimits: (projectId: string, limits: RunSpaceLimits) => Promise<void>
        start: (projectId: string, start: RunSpaceStart) => Promise<void>
        stop: (projectId: string) => Promise<void>
        setUp: (projectId: string) => Promise<void>
        record: (projectId: string, id: string) => Promise<RunSpaceRecord>
        saveSnapshot: (projectId: string, name: string) => Promise<SnapshotInfo>
        /** What going back would do. */
        compareSnapshot: (projectId: string, name: string) => Promise<SnapshotChanges>
        restoreSnapshot: (projectId: string, name: string) => Promise<SnapshotChanges>
        deleteSnapshot: (projectId: string, name: string) => Promise<void>
        onEvent: (callback: (projectId: string, event: RunSpaceEvent) => void) => () => void
      }
      /** The guided lessons of the tools. */
      toolLessons: {
        progress: () => Promise<ToolLessonProgress[]>
        save: (lessonId: string, stepsDone: number, finished: boolean) => Promise<void>
        /** Makes what a lesson practises on, and gives the command to run. */
        practice: (projectId: string, lessonId: string) => Promise<string>
      }
      toolLibrary: {
        list: (kind: string, projectId?: string) => Promise<LibraryContents>
        create: (projectId: string | undefined, place: OwnPlace, entry: NewEntry) => Promise<LibraryEntry>
        change: (projectId: string | undefined, entry: LibraryEntry) => Promise<LibraryEntry>
        /** Lets designs use an agent's draft. */
        approve: (projectId: string | undefined, entry: LibraryEntry) => Promise<LibraryEntry>
        copy: (projectId: string | undefined, from: EntryRef, to: OwnPlace) => Promise<LibraryEntry>
        /** Asks for the file. Null when the person cancels. */
        importFile: (projectId: string | undefined, kind: string, place: OwnPlace) => Promise<LibraryEntry | ForeignEntries | null>
        exportFile: (projectId: string | undefined, entry: EntryRef) => Promise<string | null>
        findUses: (projectId: string | undefined, entry: EntryRef) => Promise<UsesFound>
        updateDesigns: (projectId: string | undefined, entry: EntryRef, seen: string, designs: LibraryUse[]) => Promise<void>
        /** Null when it is deleted. Otherwise where it is used, and nothing is deleted. */
        delete: (projectId: string | undefined, entry: EntryRef, evenIfUsed?: boolean) => Promise<UsesFound | null>
      }
      library: {
        listItems: (kind?: LibraryItemKind) => Promise<LibraryItem[]>
        getItem: (id: string) => Promise<LibraryItem | null>
        createItem: (input: CreateLibraryItemInput) => Promise<LibraryItem>
        /** `version` is the one that was changed. A newer one in the library is never overwritten. */
        updateItem: (id: string, content: string, version: number) => Promise<LibraryItem>
        listProjects: (itemId: string) => Promise<LibraryItemInProject[]>
        /** `copy` and `version` are what the person saw. Anything else refuses. */
        takeNewVersion: (projectPath: string, copy: LocalLibraryCopy, version: number) => Promise<LocalLibraryCopy>
        listLocalCopies: (projectPath: string, kind?: LibraryItemKind) => Promise<LocalLibraryCopy[]>
        getLocalCopy: (projectPath: string, copyId: string) => Promise<LocalLibraryCopy | null>
        copyItemIntoProject: (projectPath: string, itemId: string) => Promise<LocalLibraryCopy>
        updateLocalCopy: (projectPath: string, copyId: string, content: string) => Promise<LocalLibraryCopy>
        publishLocalCopyBack: (
          projectPath: string,
          copyId: string
        ) => Promise<{ item: LibraryItem; copy: LocalLibraryCopy }>
        pickImportDirectory: () => Promise<string | null>
        importClaudeDirectory: (dirPath: string) => Promise<ConfigImportDraft[]>
        importCursorDirectory: (dirPath: string) => Promise<ConfigImportDraft[]>
        commitImport: (
          items: ConfigImportCommitInput[],
          targetProjectPath?: string
        ) => Promise<ConfigImportCommitResult>
        suggestContent: (
          kind: LibraryItemKind,
          currentContent: string,
          instruction: string,
          projectPath?: string
        ) => Promise<SuggestLibraryContentResult>
      }
      terminal: {
        open: (cwd: string, cols?: number, rows?: number) => Promise<TerminalOpenResult>
        write: (sessionId: string, data: string) => Promise<void>
        resize: (sessionId: string, cols: number, rows: number) => Promise<void>
        close: (sessionId: string) => Promise<void>
        onData: (callback: (event: TerminalDataEvent) => void) => () => void
        onExit: (callback: (event: TerminalExitEvent) => void) => () => void
      }
      files: {
        list: (rootPath: string) => Promise<FileTreeNode[]>
        read: (rootPath: string, path: string) => Promise<FileReadResult>
        readAtHead: (rootPath: string, path: string) => Promise<FileHeadReadResult>
        write: (rootPath: string, path: string, content: string) => Promise<void>
        create: (rootPath: string, path: string, kind: FileCreateKind) => Promise<void>
        delete: (rootPath: string, path: string) => Promise<void>
        rename: (rootPath: string, oldPath: string, newPath: string) => Promise<void>
        watch: (rootPath: string, path: string) => Promise<void>
        unwatch: (rootPath: string, path: string) => Promise<void>
        onChanged: (callback: (event: FileChangedEvent) => void) => () => void
      }
      // M4-08: dev-server stdout/stderr streaming for the Code pane's Logs
      // view — see `src/main/worktree/dev-server.ts`.
      devServer: {
        getOutput: (worktreeSessionId: string) => Promise<DevServerOutputEvent[]>
        watch: (worktreeSessionId: string) => Promise<void>
        unwatch: (worktreeSessionId: string) => Promise<void>
        onData: (callback: (event: DevServerOutputEvent) => void) => () => void
        getStatus: (projectPath: string, worktreeSessionId: string) => Promise<DevServerStatus | null>
        // QA fix round: the Preview pane's actual Start/Stop control.
        start: (projectPath: string, worktreeSessionId: string) => Promise<DevServerStartResult>
        stop: (projectPath: string, worktreeSessionId: string) => Promise<void>
        hasStartScript: (projectPath: string) => Promise<boolean>
      }
      // Milestone 6 Phase 2 — courses (M6-04/M6-05/M6-06/M6-07).
      courses: {
        create: (title: string) => Promise<string>
        copy: (courseId: string) => Promise<string>
        update: (courseId: string, details: { title: string; description: string }) => Promise<void>
        delete: (courseId: string) => Promise<void>
        export: (courseId: string, filePath: string) => Promise<CourseExportResult>
        import: (filePath: string) => Promise<CourseImportResult>
        commandsToAllow: (courseId: string) => Promise<CourseCommand[]>
        allowCommands: (courseId: string, commands: CourseCommand[]) => Promise<void>
        get: (courseId: string) => Promise<CourseSummary | null>
        setDefaultTutorRulesRef: (courseId: string, ruleSetId: string) => Promise<void>
        getGraph: (courseId: string) => Promise<LessonGraph>
        saveGraph: (courseId: string, nodes: LessonGraphNode[], edges: LessonGraphEdge[]) => Promise<void>
        deleteLesson: (lessonId: string) => Promise<void>
        // M6-11
        setSandboxMode: (courseId: string, sandboxMode: CourseSandboxMode) => Promise<void>
        getTrackDefinitions: (courseId: string) => Promise<CourseTrackDefinition[]>
        saveTrackDefinitions: (courseId: string, tracks: CourseTrackDefinition[]) => Promise<void>
        // Milestone 6 Phase 5 (final) — M6-14 course list/player.
        list: () => Promise<LearnerCourseSummary[]>
        getSidebar: (courseId: string) => Promise<PlayerSidebar>
        chooseTrack: (courseId: string, trackName: string) => Promise<void>
        completeLesson: (courseId: string, lessonId: string) => Promise<void>
        getEnrollment: (courseId: string) => Promise<EnrollmentState>
        setRealProject: (courseId: string, projectId: string) => Promise<void>
        openExportDialog: (title: string) => Promise<string | null>
        openImportDialog: () => Promise<string | null>
      }
      tutorRules: {
        get: (ruleSetId: string) => Promise<TutorRule[] | null>
        save: (ruleSetId: string, rules: TutorRuleInput[]) => Promise<void>
        checkFileWrite: (lessonId: string, filePath: string) => Promise<TutorFileWriteCheckResult>
      }
      lessonContent: {
        listBlocks: (lessonId: string) => Promise<LessonBlock[]>
        saveBlocks: (lessonId: string, blocks: LessonBlockInput[]) => Promise<void>
        generateFromDescription: (description: string, audience?: string) => Promise<GenerateLessonContentResult>
        gradeOpenEnded: (questionId: string, learnerResponse: string, model?: string) => Promise<GradeOpenEndedQuizResponseResult>
      }
      // M6-08
      lessonActivity: {
        list: (lessonId: string) => Promise<LessonActivityEntry[]>
        recordAsk: (lessonId: string, text: string) => Promise<LessonActivityEntry>
      }
      tutorAgent: {
        invokeFileWrite: (params: {
          lessonId: string
          learnerAsk: string
          sandboxDir: string
          courseDefaultRulesRef: string | null
          lessonRulesRef: string | null | undefined
          attempt: TutorWriteAttempt
        }) => Promise<TutorActionOutcome>
      }
      // M6-09/M6-10
      codeTask: {
        listStages: (lessonId: string) => Promise<CodeTaskStageSummary[]>
        saveStages: (lessonId: string, stages: CodeTaskStageInput[]) => Promise<CodeTaskStageSummary[]>
        dryRunStage: (stageId: string) => Promise<CodeTaskCheckRunResult>
        submitStage: (
          stageId: string,
          learnerFiles?: Array<{ path: string; content: string }>
        ) => Promise<CodeTaskCheckRunResult>
        getFiles: (stageId: string) => Promise<CodeTaskFiles>
        saveFiles: (stageId: string, files: CodeTaskFiles) => Promise<void>
      }
    }
  }
}

import { ipcMain, app, shell, BrowserWindow } from 'electron'
import Database from 'better-sqlite3'
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'fs'
import { join, basename, sep } from 'path'
import { IPC_CHANNELS, LIBRARY_ITEM_KINDS, type Project, type Task, type TaskImage, type AttachItemInput, type OpenedItem, type Run, type RunFile, RunWithTitle, type WorktreeSession, type StoredRecommendation, type DimensionGrade, type LatestGradeResult, type ImprovementNotification, type DimensionGradeHistory, type UpdateCheckResult, type LibraryItem, type LibraryItemKind, type LocalLibraryCopy, type LibraryItemInProject, type CreateLibraryItemInput, type GeneratePipelineResult, type ConfigImportDraft, type ConfigImportCommitInput, type ConfigImportCommitResult, type SuggestLibraryContentResult, type FileTreeNode, type FileReadResult, type FileHeadReadResult, type FileCreateKind, type DevServerStatus, type DevServerStartResult, type EvaluationRunResult, type CourseImportResult, type CourseCommand, type CourseExportResult, type CourseSummary, type LessonGraph, type LessonGraphNode, type LessonGraphEdge, type TutorRule, type TutorRuleInput, type TutorFileWriteCheckResult, type LessonBlock, type LessonBlockInput, type LessonActivityEntry, type TutorActionOutcome, type CodeTaskStageInput, type CodeTaskStageSummary, type CodeTaskCheckRunResult, type CourseSandboxMode, type CourseTrackDefinition, type GenerateLessonContentResult, type GradeOpenEndedQuizResponseResult, type LearnerCourseSummary, type PlayerSidebar, type EnrollmentState, type AutomaticStart, type AutomaticStartRef, type AgentMessage, type GithubIssueFilter, type GithubIssueSummary, type TechDebt, type RunExercise, type ExerciseResult, type TaskChanges, type CodeTaskFiles } from '@shared/ipc-types'
import { sendToWindow } from '../send-to-window'
import { pickPath, pickSavePath } from '../open-dialog'
import { registerAuthorizedTargetsHandlers } from './authorized-targets-handlers'
import { registerRunSpaceHandlers } from './run-space-handlers'
import { registerVaultHandlers } from './vault-handlers'
import { registerToolLessonHandlers } from './tool-lesson-handlers'
import { registerBoardHandlers } from './board-handlers'
import { registerCaptureHandlers } from './capture-handlers'
import { registerSchematicHandlers } from './schematic-handlers'
import { registerToolLibraryHandlers } from './tool-library-handlers'
import { systemName } from '../system-name'
import { checkForUpdate, downloadUpdate, quitAndInstall } from '../updater'
import { getRunMessages } from '../pipeline/run-messages'
import { startToolServer } from '../mcp/tool-server'
import type { ToolServerTool } from '@shared/tool-servers'
import { readStoredImage } from '../stored-images'
import type { McpServerDefinition, InvokeModelStep, SaveSourceResult, PipelineAST, RuleDraft } from '@shared/pipeline-types'
import { classifyRuleText } from '../pipeline/rule-authoring'
import { generatePipelineFromDescription } from '../pipeline/pipeline-generator'
import { getDatabase } from '../db/database'
import { ensureProjectRow } from '../db/project-row'
import { parseShopfloorYaml } from '../yaml/parser'
import { flushAstServices, getAstService } from '../yaml/ast-service'
import {
  AutomaticStarts,
  listAutomaticStarts,
  renameAutomaticStarts,
  setAutomaticStartOn
} from '../pipeline/automatic-starts'
import { missingProviderMessage } from '../providers/missing-provider'
import { providerRegistry } from '../providers/registry'
import { OllamaProvider } from '../providers/ollama'
import { ANTHROPIC_MODELS, claudeSignIn } from '../providers/anthropic'
import { saveProvidersConfig } from '../providers/global-config'
import { saveCredential, loadCredential, clearCredential } from '../providers/keychain'
import {
  startDeviceFlow as githubStartDeviceFlow,
  pollDeviceFlow as githubPollDeviceFlow,
  isGithubConnected,
  isBrowserSignInAvailable,
  connectWithToken,
  clearGithubToken,
  listIssueLabels,
  listOpenIssues,
  listOpenPullRequests,
  getPullRequestDiff,
  listPullRequestReviewComments,
  postPullRequestReviewComment,
  submitPullRequestReview,
  mergePullRequest,
  getCommitCheckRuns,
  getDeploymentStatuses,
  getPullRequestChecksSummary
} from '../integrations/github'
import { connectGithubRepo, createGithubRepo, getGithubProjectSetup } from '../integrations/github-project'
import { generatePrComprehensionQuestion, checkPrComprehensionAnswer } from '../integrations/pr-comprehension'
import { checkTechDebt, getTechDebt } from '../tech-debt/tech-debt'
import { projectTools, saveToolingConfig, type ToolingConfig } from '../tech-debt/tooling-resolver'
import {
  listActiveSessions,
  cleanupOrphanedSessions,
  getSessionForRun,
  getWorktreeSessionById
} from '../worktree/manager'
import { DB_PATH_ENV_VAR, dbPathForWorktree } from '../worktree/env-conventions'
import { cloneProject, newProjectYaml, scaffoldNewProject, scaffoldPracticeProject, scaffoldSampleProject, type ScaffoldedProject } from '../projects/project-creation'
import { readProjectFacts } from '../projects/project-facts'
import { commitSetup, startRepository } from '../projects/project-git'
import type { ProjectFacts, ProjectSetup } from '@shared/starter-pipelines'
import { getBoard } from '../tasks/board-setup'
import { noteMoves } from '../tasks/task-moves'
import { blockersOf, getTask, listTasks, updateTask, deleteTask } from '../tasks/task-status'
import { SAMPLE_TASK } from '../../shared/sample-project'
import { insertTask } from '../tasks/insert-task'
import { attachSentItem, openItem } from '../tasks/task-items'
import { saveTaskImages, getTaskImages } from '../tasks/task-images'
import {
  buildTranscript,
  gradeRun,
  saveGradeResults,
  getGradesForRun,
  getMostRecentGradedRunId,
  getGradeHistory,
  recordTriggerAction
} from '../game/grading-engine'
import { addRunToProject, checkOutRunWork, deleteUnfinishedWork, listRunFiles } from '../output/unfinished-work'
import { resolveGate, stopRun, submitRun, tryAgain, requestManualTakeover } from '../pipeline/runner'
import { getRuleOverridesForRun } from '../pipeline/rule-override-service'
import { getActivePausesForProject, getRunLimit, setRunLimit } from '../pipeline/run-concurrency-service'
import { listNotifications, dismissNotification } from '../game/notifications'
import { getWaveSteps, getWaveSummary, getActiveRunsAtOrPastStep } from '../game/wave-service'
import {
  recordRunMerge,
  getRunIdForBranch,
  listMergedRuns,
  getHeldAfterMergeFlags,
  flagHeldAfterMergeManually,
  getPendingSuggestions,
  confirmSuggestedFlag,
  rejectSuggestedFlag
} from '../game/held-after-merge'
import { dispatchTriggerActions, LockedRewriteTargetError } from '../game/trigger-orchestrator'
import {
  listRewriteSkillProposals,
  approveRewriteSkillProposal,
  rejectRewriteSkillProposal,
  runToTryAgain,
  type RewriteSkillProposal
} from '../game/rewrite-skill-proposals'
import { getPipelineMetrics } from '../pipeline/metrics-service'
import { runEvaluation } from '../pipeline/evaluation-service'
import { getTotalXp, listExercises, openExercise, submitExercise } from '../game/run-exercise'
import {
  listRecommendations,
  dismissRecommendation
} from '../game/recommendation-engine'
import { recordPrReviewEvent } from '../game/rework-signals'
import {
  createLibraryItem,
  getLibraryItem,
  listLibraryItems,
  copyLibraryItemIntoProject,
  listProjectsWithItem,
  newestCopy,
  takeNewVersion,
  updateLibraryItem,
  getLocalCopy,
  listLocalCopies,
  updateLocalCopy,
  publishLocalCopyBack
} from '../library/library-service'
import { importClaudeDirectory, importCursorDirectory } from '../library/config-import'
import { suggestLibraryContent } from '../library/content-assistant'
import {
  exportCourseToFile,
  getCourseSummary,
  setCourseDefaultTutorRulesRef
} from '../courses/course-bundle-service'
import { getLessonGraph, saveLessonGraph, deleteLessonNode } from '../courses/lesson-graph-service'
import {
  getTutorRuleSet,
  replaceTutorRuleSet,
  checkTutorFileWrite,
  type TutorRuleTier
} from '../courses/tutor-rules-service'
import { listLessonBlocks, saveLessonBlocks, gradeOpenEndedQuizResponse } from '../courses/lesson-content-service'
import { generateLessonContentFromDescription } from '../courses/lesson-content-generator'
import { recordLearnerAsk, listLessonActivity } from '../courses/lesson-activity-service'
import { invokeTutorFileWrite } from '../courses/tutor-agent-service'
import { buildTutorInvocationContext } from '../courses/tutor-rules-service'
import { getStageFiles, listStages, saveStageFiles, saveStages } from '../courses/code-task-authoring-service'
import {
  assertCourseEditable,
  assertLessonEditable,
  assertStageEditable,
  assertTutorRulesEditable,
  copyCourse,
  createCourse,
  deleteCourse,
  updateCourse
} from '../courses/course-authoring-service'
import {
  gradeStage,
  setCourseSandboxMode,
  ensureEnrollment,
  getCourseOfStage
} from '../courses/code-task-execution-service'
import { getTrackDefinitions, saveTrackDefinitions } from '../courses/course-settings-service'
import {
  listCoursesForLearner,
  getPlayerSidebar,
  chooseTrack,
  markLessonComplete,
  getEnrollmentState,
  getRealProjectForEnrollment,
  setRealProjectForEnrollment,
  importCourseFromFileWithNotice
} from '../courses/course-player-service'
import { allowCommands, listCommandsToAllow } from '../courses/course-commands'
import { seedStarterCourses } from '../courses/starter-courses'
import { openSession, writeToSession, resizeSession, closeSession } from '../terminal/interactive-session'
import {
  getDevServerOutputBuffer,
  watchDevServerOutput,
  unwatchDevServerOutput,
  getDevServerStatus,
  startDevServer,
  stopDevServer,
  type DevServerOutputChunk
} from '../worktree/dev-server'
import {
  listTree,
  readFile as readScopedFile,
  readFileAtHead,
  writeFile as writeScopedFile,
  createFile as createScopedFile,
  deleteFile as deleteScopedFile,
  renameFile as renameScopedFile,
  watchFile,
  unwatchFile
} from '../files/file-service'

// ---------------------------------------------------------------------------
// Per-project database management
// ---------------------------------------------------------------------------

/** Cache of open per-project databases, keyed by projectPath. */
const projectDbCache = new Map<string, Database.Database>()

/** In-memory index from taskId → projectPath, populated on task creation and
 *  whenever a project's tasks are listed (so tasks from earlier sessions work). */
const taskProjectIndex = new Map<string, string>()

/** Review events that count as a verdict on a run. Any other event (a plain
 *  comment) is not one and is deliberately absent. */
const PR_REVIEW_DECISIONS = new Map<string, 'changes_requested' | 'approved'>([
  ['REQUEST_CHANGES', 'changes_requested'],
  ['APPROVE', 'approved']
])

/**
 * Open (or return a cached) SQLite database for the given project directory.
 * The database lives at `<projectPath>/.shopfloor/state.db`.
 */
function getOrOpenProjectDb(projectPath: string): Database.Database {
  if (!projectDbCache.has(projectPath)) {
    const shopfloorDir = join(projectPath, '.shopfloor')
    mkdirSync(shopfloorDir, { recursive: true })
    projectDbCache.set(projectPath, getDatabase(join(shopfloorDir, 'state.db'), 'project'))
  }
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  return projectDbCache.get(projectPath)!
}

// ---------------------------------------------------------------------------
// Row types returned from better-sqlite3 (snake_case columns)
// ---------------------------------------------------------------------------

interface ProjectRow {
  id: string
  name: string
  path: string
  created_at: number
  updated_at: number
}

interface RunRow {
  id: string
  task_id: string
  status: string
  branch_name: string | null
  branch_url: string | null
  started_at: number | null
  completed_at: number | null
  error: string | null
  stopped: number
  no_changes: number
  pipeline_name: string | null
  started_by: string | null
}

// ---------------------------------------------------------------------------
// Mapping helpers
// ---------------------------------------------------------------------------

function rowToProject(row: ProjectRow): Project {
  return {
    id: row.id,
    name: row.name,
    path: row.path,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function rowToRun(row: RunRow): Run {
  return {
    id: row.id,
    taskId: row.task_id,
    status: row.status as Run['status'],
    branchName: row.branch_name,
    branchUrl: row.branch_url,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    error: row.error,
    stopped: row.stopped === 1,
    noChanges: row.no_changes === 1,
    pipelineName: row.pipeline_name,
    startedBy: row.started_by
  }
}

// ---------------------------------------------------------------------------
// Library IPC input validation (M2-03)
//
// library-service.ts's functions throw plain `Error`s for not-found cases
// ("Library item not found", etc.) — that's this app's existing convention
// (no response-envelope wrapping; see GithubOutputError for the one place a
// typed subclass is used, and even that is thrown directly, not wrapped). On
// writes we validate *before* calling the service so a malformed request
// never reaches better-sqlite3's CHECK constraint — the schema-level check
// is a backstop, not the validation layer.
// ---------------------------------------------------------------------------

function assertValidLibraryItemKind(kind: unknown): asserts kind is LibraryItemKind {
  if (typeof kind !== 'string' || !LIBRARY_ITEM_KINDS.includes(kind as LibraryItemKind)) {
    throw new Error(
      `Invalid library item kind: ${JSON.stringify(kind)}. Must be one of: ${LIBRARY_ITEM_KINDS.join(', ')}`
    )
  }
}

function assertNonEmptyString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string`)
  }
}

const TUTOR_RULE_TIERS: readonly TutorRuleTier[] = ['locked', 'overridable', 'recommended']

function assertValidTutorRuleTier(tier: unknown): asserts tier is TutorRuleTier {
  if (typeof tier !== 'string' || !TUTOR_RULE_TIERS.includes(tier as TutorRuleTier)) {
    throw new Error(
      `Invalid tutor rule tier: ${JSON.stringify(tier)}. Must be one of: ${TUTOR_RULE_TIERS.join(', ')}`
    )
  }
}

/**
 * Resolves a project's configured GitHub `owner/repo` string from its
 * shopfloor.yaml. Shared by every github:* handler that takes a
 * `projectPath` (the renderer never has the raw repo string itself).
 */
function resolveGithubRepo(projectPath: string): string {
  const yamlPath = join(projectPath, 'shopfloor.yaml')
  const { config, errors } = parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
  if (!config || errors.length > 0) {
    throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
  }

  const repo = config.integrations?.github?.repo
  if (repo == null) {
    throw new Error('No GitHub repo configured in shopfloor.yaml (integrations.github.repo)')
  }
  return repo
}

/** 'ollama' -> 'Ollama'. Every current provider's `.name` is already a plain
 *  lowercase word, so this is the whole of "display label for a provider". */
function capitalizeProviderName(providerName: string): string {
  return providerName.charAt(0).toUpperCase() + providerName.slice(1)
}

/**
 * Shapes one provider's raw `listModels()` ids into the evaluation picker's
 * display entries (`providers:list-evaluation-models`). Each provider's
 * `listModels()` has its own id convention (see provider-types.ts's
 * `Provider.listModels` doc and each provider's own implementation) — this
 * is the one place that knowledge is centralized, rather than the renderer
 * having to know it too.
 */
function buildEvaluationModelEntries(
  providerName: string,
  rawIds: string[]
): import('@shared/ipc-types').EvaluationModelEntry[] {
  return rawIds.map((rawId) => {
    if (providerName === 'anthropic') {
      // AnthropicProvider.listModels() already returns 'anthropic/<model-id>'.
      const modelKey = rawId.startsWith('anthropic/') ? rawId.slice('anthropic/'.length) : rawId
      return { id: rawId, label: ANTHROPIC_MODELS[modelKey] ?? modelKey }
    }
    if (providerName === 'ollama') {
      // OllamaProvider.listModels() returns bare model names (its own
      // /api/tags response, no provider prefix) — add the `{provider}/{model}`
      // id convention the picker (and ModelDropdown before it) expects.
      return { id: `ollama/${rawId}`, label: rawId }
    }
    // Codex/Grok Build (and any future single-placeholder provider):
    // listModels() returns [providerName] itself — one fixed row, labeled
    // with the provider's own display name rather than its raw id.
    return { id: rawId, label: capitalizeProviderName(providerName) }
  })
}

/** Terminals, servers and file watchers can still report something while their window is closing. */
function sendTo(win: BrowserWindow | undefined, channel: string, payload: unknown): void {
  if (win != null) sendToWindow(win, channel, payload)
}

// ---------------------------------------------------------------------------
// Handler registration
// ---------------------------------------------------------------------------

/**
 * Register IPC handlers.
 *
 * @param db          Global registry database (projects + settings tables).
 * @param getProjectDb  Factory that opens the per-project `state.db` for a
 *                    given project directory.  Defaults to returning `db`
 *                    so that in-memory test setups remain unchanged.
 */
export function registerHandlers(
  db: Database.Database,
  getProjectDb: (projectPath: string) => Database.Database = () => db,
  automaticStarts = new AutomaticStarts({ globalDb: db, getProjectDb, getWindow: () => BrowserWindow.getAllWindows()[0] })
): void {
  // ---- projects:register --------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROJECTS_REGISTER, (_event, projectPath: string): Project => {
    const shopfloorDir = join(projectPath, '.shopfloor')
    mkdirSync(shopfloorDir, { recursive: true })

    const now = Date.now()
    const id = crypto.randomUUID()
    const name = basename(projectPath)

    const existing = db
      .prepare('SELECT * FROM projects WHERE path = ?')
      .get(projectPath) as ProjectRow | undefined

    let project: Project
    if (existing) {
      project = rowToProject(existing)
    } else {
      db.prepare(
        'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(id, name, projectPath, now, now)
      project = rowToProject(db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow)
    }

    const projectDb = getProjectDb(projectPath)
    ensureProjectRow(projectDb, project)

    return project
  })

  // ---- projects:list ------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROJECTS_LIST, (): Project[] => {
    // Without the ones a course runs its code tasks in, which nobody added.
    const courseProjects = courseSandboxRootDir() + sep
    const rows = db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all() as ProjectRow[]
    return rows.filter((row) => !row.path.startsWith(courseProjects)).map(rowToProject)
  })

  // ---- tasks:create -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.TASKS_CREATE,
    (
      _event,
      projectId: string,
      input: {
        title: string
        description: string
        images?: Array<{ name: string; dataUrl: string }>
        sourceIssueNumber?: number
        sourceIssueUrl?: string
      }
    ): Task => {
      const projectRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined
      if (!projectRow) throw new Error(`Project not found: ${projectId}`)

      const projectDb = getProjectDb(projectRow.path)
      ensureProjectRow(projectDb, projectRow)
      const id = insertTask(projectDb, projectId, input)
      if (input.images != null && input.images.length > 0) {
        saveTaskImages(projectDb, projectRow.path, id, input.images)
      }

      taskProjectIndex.set(id, projectRow.path)

      const task = getTask(projectDb, id)
      if (task == null) throw new Error(`Task not found: ${id}`)
      return task
    }
  )

  // ---- tasks:update / tasks:delete -----------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.TASKS_UPDATE,
    async (_event, { projectPath, taskId, changes }: { projectPath: string; taskId: string; changes: TaskChanges }): Promise<Task> => {
      const projectDb = getProjectDb(projectPath)
      const before = getTask(projectDb, taskId)?.stage
      const task = updateTask(projectDb, taskId, changes)
      const stage = task.stage !== before ? getBoard(projectDb).stages.find((s) => s.id === task.stage) : undefined
      if (stage?.start == null) return task
      // The task stays where the person put it, also when nothing starts
      const blockers = blockersOf(projectDb, taskId)
      if (blockers.length > 0) throw new Error(`"${task.title}" is in ${stage.name}, but nothing started: it waits for ${blockers.join(', ')}.`)
      try {
        await startTask(projectPath, taskId, stage.start, { startedBy: `its move to ${stage.name}` })
      } catch (err) {
        throw new Error(`"${task.title}" is in ${stage.name}, but nothing started. ${err instanceof Error ? err.message : String(err)}`)
      }
      return task
    }
  )
  ipcMain.handle(IPC_CHANNELS.TASKS_DELETE, (_event, { projectPath, taskId }: { projectPath: string; taskId: string }): void =>
    deleteTask(getProjectDb(projectPath), projectPath, taskId)
  )

  // ---- tasks:attach-item / tasks:get-item: Send to between tools ------------
  const openProject = (projectId: string): { projectDb: Database.Database; path: string } => {
    const projectRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined
    if (!projectRow) throw new Error(`Project not found: ${projectId}`)
    const projectDb = getProjectDb(projectRow.path)
    ensureProjectRow(projectDb, projectRow)
    return { projectDb, path: projectRow.path }
  }
  ipcMain.handle(IPC_CHANNELS.TASKS_ATTACH_ITEM, (_event, input: AttachItemInput): { taskId: string; itemId: string } => {
    const { projectDb, path } = openProject(input.projectId)
    const attached = attachSentItem(projectDb, input)
    taskProjectIndex.set(attached.taskId, path)
    return attached
  })
  ipcMain.handle(
    IPC_CHANNELS.TASKS_GET_ITEM,
    (_event, { projectId, taskId, itemId }: { projectId: string; taskId: string; itemId?: string }): OpenedItem | null =>
      openItem(openProject(projectId).projectDb, taskId, itemId)
  )

  // ---- tasks:get-images -----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.TASKS_GET_IMAGES, (_event, taskId: string): TaskImage[] => {
    const projectPath = taskProjectIndex.get(taskId)
    if (!projectPath) return []
    const projectDb = getProjectDb(projectPath)
    return getTaskImages(projectDb, taskId)
  })

  // ---- tasks:list ---------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.TASKS_LIST, (_event, projectId: string): Task[] => {
    const projectRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined
    if (!projectRow) return []

    const projectDb = getProjectDb(projectRow.path)
    ensureProjectRow(projectDb, projectRow)
    noteMoves(projectDb)
    const tasks = listTasks(projectDb, projectId)
    // Without this, runs:get returns null for every task created before the
    // last restart, hiding what startup recovery did with its run.
    for (const task of tasks) taskProjectIndex.set(task.id, projectRow.path)
    return tasks
  })

  // ---- runs:get -----------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.RUNS_GET, (_event, taskId: string): Run | null => {
    const projectPath = taskProjectIndex.get(taskId)
    if (!projectPath) return null

    const projectDb = getProjectDb(projectPath)
    const row = projectDb
      .prepare('SELECT * FROM runs WHERE task_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(taskId) as RunRow | undefined
    return row ? rowToRun(row) : null
  })

  // ---- runs:get-latest: a pipeline's latest run, or one of its runs by id ----
  ipcMain.handle(
    IPC_CHANNELS.RUNS_GET_LATEST,
    (
      _event,
      { projectId, projectPath, pipelineName, runId }: { projectId: string; projectPath: string; pipelineName: string; runId?: string }
    ): RunWithTitle | null => {
      // One that is going comes before one that has ended or waits its turn.
      const row = getProjectDb(projectPath)
        .prepare(
          `SELECT r.*, t.title AS task_title FROM runs r JOIN tasks t ON t.id = r.task_id
           WHERE t.project_id = ? AND t.is_evaluation = 0 AND r.pipeline_name = ? AND (? IS NULL OR r.id = ?)
           ORDER BY r.status IN ('running', 'pending') DESC, r.rowid DESC LIMIT 1`
        )
        .get(projectId, pipelineName, runId ?? null, runId ?? null) as (RunRow & { task_title: string }) | undefined
      return row ? { ...rowToRun(row), taskTitle: row.task_title } : null
    }
  )

  // ---- dialog:open-course-file ----------------------------------------------
  // M6-14: "Import a course file…"'s real file picker — returns the chosen
  // path, or null if canceled; the caller still makes the separate
  // `courses:import` call (keeps the dialog and the actual import two
  // explicit steps, same shape as `dialog:open-project` above does for
  // project registration).
  ipcMain.handle(IPC_CHANNELS.DIALOG_OPEN_COURSE_FILE, async (): Promise<string | null> => {
    return pickPath({
      properties: ['openFile'],
      filters: [{ name: 'Shopfloor course packet', extensions: ['json', 'sfcourse'] }]
    })
  })

  ipcMain.handle(IPC_CHANNELS.DIALOG_SAVE_COURSE_FILE, (_event, { title }: { title: string }): Promise<string | null> => {
    assertNonEmptyString(title, 'title')
    return pickSavePath(`${title}.sfcourse`, { filters: [{ name: 'Shopfloor course', extensions: ['sfcourse', 'json'] }] })
  })

  // ---- dialog:open-project ------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.DIALOG_OPEN_PROJECT, async (): Promise<Project | null> => {
    const projectPath = await pickPath({ properties: ['openDirectory'] })
    if (projectPath == null) return null

    const shopfloorDir = join(projectPath, '.shopfloor')
    mkdirSync(shopfloorDir, { recursive: true })

    const now = Date.now()
    const id = crypto.randomUUID()
    const name = basename(projectPath)

    const existing = db
      .prepare('SELECT * FROM projects WHERE path = ?')
      .get(projectPath) as ProjectRow | undefined

    let project: Project
    if (existing) {
      project = rowToProject(existing)
    } else {
      db.prepare(
        'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(id, name, projectPath, now, now)
      project = rowToProject(db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow)
    }

    const projectDb = getProjectDb(projectPath)
    ensureProjectRow(projectDb, project)

    return project
  })

  // ---- shared helper for projects:clone / projects:create-new ------------
  // Same "create .shopfloor/, insert DB row" shape as PROJECTS_REGISTER /
  // DIALOG_OPEN_PROJECT above — kept local rather than factored into those
  // existing handlers so this ticket doesn't touch working "open folder"
  // code.
  function registerNewProjectRow(projectPath: string, name: string): Project {
    const shopfloorDir = join(projectPath, '.shopfloor')
    mkdirSync(shopfloorDir, { recursive: true })

    const now = Date.now()
    const id = crypto.randomUUID()

    db.prepare(
      'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(id, name, projectPath, now, now)
    const project = rowToProject(
      db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow
    )

    const projectDb = getProjectDb(projectPath)
    ensureProjectRow(projectDb, project)

    return project
  }

  // ---- projects:clone ------------------------------------------------------
  // Clones a git repo into the projects root (src/main/projects/project-creation.ts)
  // and registers it the same way open-folder does. On clone failure, the
  // service already cleans up any partial clone directory — no DB row is
  // inserted here unless the clone itself succeeded.
  ipcMain.handle(IPC_CHANNELS.PROJECTS_CLONE, async (_event, repoUrl: string): Promise<Project> => {
    const { path, name } = await cloneProject(repoUrl)
    return registerNewProjectRow(path, name)
  })

  // ---- projects:create-new --------------------------------------------------
  // Scaffolds a brand-new, empty project directory (minimal .shopfloor/ +
  // shopfloor.yaml with zero pipelines) and registers it.
  const createdHere = new Set<string>()
  async function startProject({ path, name }: ScaffoldedProject, files?: string[]): Promise<Project> {
    try {
      await startRepository(path, files)
    } catch (err) {
      // The folder was made just now, so nothing of the person's is in it.
      rmSync(path, { recursive: true, force: true })
      throw new Error(`Could not start a git repository for the project: ${err instanceof Error ? err.message : String(err)}`)
    }
    createdHere.add(path)
    return registerNewProjectRow(path, name)
  }
  ipcMain.handle(IPC_CHANNELS.PROJECTS_CREATE_NEW, async (_event, name: string): Promise<Project> => startProject(scaffoldNewProject(name)))

  // ---- projects:create-practice ---------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROJECTS_CREATE_PRACTICE, async (): Promise<Project> => {
    const { files, ...project } = scaffoldPracticeProject()
    return startProject(project, files)
  })

  // ---- projects:create-sample -----------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROJECTS_CREATE_SAMPLE, async (_event, model: string): Promise<{ project: Project; taskId: string }> => {
    const { files, ...made } = scaffoldSampleProject(model)
    const project = await startProject(made, files)
    const projectDb = getProjectDb(project.path)
    const taskId = insertTask(projectDb, project.id, SAMPLE_TASK)
    updateTask(projectDb, taskId, { doneWhen: SAMPLE_TASK.doneWhen })
    return { project, taskId }
  })

  // ---- project:facts --------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROJECT_FACTS, (_event, projectPath: string): Promise<ProjectFacts> =>
    readProjectFacts(projectPath)
  )

  // ---- project:create-shopfloor-yaml --------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.PROJECT_CREATE_YAML,
    async (_event, projectPath: string, config: ProjectSetup): Promise<void> => {
      if ((await readProjectFacts(projectPath)).hasPipelines) {
        throw new Error('This project already has pipelines, so its shopfloor.yaml was left as it is.')
      }
      writeFileSync(join(projectPath, 'shopfloor.yaml'), newProjectYaml(config), 'utf8')
      if (createdHere.delete(projectPath)) await commitSetup(projectPath, 'Set up Shopfloor')
    }
  )

  // ---- yaml:parse ---------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.YAML_PARSE, (_event, content: string) =>
    parseShopfloorYaml(content)
  )

  // ---- providers:ping -----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_PING, async (_event, { name }: { name: string }): Promise<boolean> => {
    const provider = providerRegistry.get(name)
    if (provider?.ping == null) return false
    return provider.ping()
  })

  // ---- providers:test-connection ------------------------------------------
  // Explicit, user-triggered real connectivity check (may place a real/billed
  // call) — distinct from ping(), which is the cheap check used by the
  // automatic polling sweep.
  ipcMain.handle(
    IPC_CHANNELS.PROVIDERS_TEST_CONNECTION,
    async (_event, { name }: { name: string }): Promise<boolean> => {
      const provider = providerRegistry.get(name)
      if (provider?.testConnection == null) return false
      return provider.testConnection()
    }
  )

  // ---- providers:list-models ----------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_LIST_MODELS, async (_event, { provider: providerName }: { provider: string }): Promise<string[]> => {
    const provider = providerRegistry.get(providerName)
    if (!provider) throw new Error(missingProviderMessage(providerName))
    // listModels() is a utility method on OllamaProvider, not part of the Provider interface
    if (provider instanceof OllamaProvider) return provider.listModels()
    throw new Error(`Provider "${providerName}" does not support listing models`)
  })

  // ---- providers:list-evaluation-models -----------------------------------
  // The evaluation picker's data source (M5-08): every provider
  // `getStatuses()` currently reports online, with that provider's
  // `listModels()` result shaped for display. Offline/never-configured
  // providers are excluded server-side — the renderer never sees them, so
  // there's nothing for the picker to flag or filter on its own (AC #6).
  ipcMain.handle(
    IPC_CHANNELS.PROVIDERS_LIST_EVALUATION_MODELS,
    async (): Promise<import('@shared/ipc-types').EvaluationProviderGroup[]> => {
      const groups: import('@shared/ipc-types').EvaluationProviderGroup[] = []

      for (const status of providerRegistry.getStatuses()) {
        if (!status.online) continue
        const provider = providerRegistry.get(status.name)
        if (provider?.listModels == null) continue

        let rawIds: string[]
        try {
          // Isolated per provider: Ollama's listModels() is a live network
          // call (`/api/tags`) that can fail independently of its cheap
          // ping() — one provider's failure here must not drop every other
          // online provider's models from the response.
          rawIds = await provider.listModels()
        } catch {
          continue
        }
        if (rawIds.length === 0) continue

        const models = buildEvaluationModelEntries(status.name, rawIds)
        groups.push({
          id: status.name,
          label: capitalizeProviderName(status.name),
          singleModel: models.length === 1,
          models
        })
      }

      return groups
    }
  )

  // ---- providers:ping-all -------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_PING_ALL, async (): Promise<import('@shared/ipc-types').ProviderStatus[]> => {
    return providerRegistry.pingAll()
  })

  // ---- providers:save-key -------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_SAVE_KEY, (_event, { key, value }: { key: string; value: string }): Promise<void> => {
    return saveCredential(key, value)
  })

  // ---- providers:has-key --------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_HAS_KEY, async (_event, { key }: { key: string }): Promise<boolean> => {
    return (await loadCredential(key)) !== null
  })

  // ---- providers:clear-key ------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_CLEAR_KEY, (_event, { key }: { key: string }): void => {
    clearCredential(key)
  })

  // ---- providers:get-config -----------------------------------------------
  // Returns non-secret config (e.g. Ollama base URL)
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_GET_CONFIG, async (_event, { name }: { name: string }): Promise<import('@shared/ipc-types').ProviderConfig> => {
    if (name === 'ollama') {
      const provider = providerRegistry.get('ollama')
      if (provider instanceof OllamaProvider) return { baseUrl: provider.baseUrl }
    }
    if (name === 'anthropic') return { signIn: await claudeSignIn() }
    return {}
  })

  // ---- providers:save-config ----------------------------------------------
  // Persists non-secret config to ~/.shopfloor/config.yaml
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_SAVE_CONFIG, (_event, { name, config }: { name: string; config: import('@shared/ipc-types').ProviderConfig }): void => {
    if (name === 'ollama' && config.baseUrl != null) saveProvidersConfig({ ollama: { base_url: config.baseUrl } })
    if (name === 'anthropic' && config.signIn != null) saveProvidersConfig({ anthropic: { sign_in: config.signIn } })
  })

  // ---- worktree:list-sessions ---------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.WORKTREE_LIST_SESSIONS,
    (_event, { projectId }: { projectId: string }): WorktreeSession[] => {
      const projectRow = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId) as { path: string } | undefined
      if (!projectRow) return []
      return listActiveSessions(getProjectDb(projectRow.path), projectId)
    }
  )

  // ---- worktree:cleanup-orphans -------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.WORKTREE_CLEANUP_ORPHANS,
    async (_event, { projectId: _projectId, projectPath }: { projectId: string; projectPath: string }): Promise<void> =>
      cleanupOrphanedSessions(getProjectDb(projectPath), projectPath)
  )

  // ---- worktree:get-session-for-run (M4-09) --------------------------------
  ipcMain.handle(
    IPC_CHANNELS.WORKTREE_GET_SESSION_FOR_RUN,
    (_event, { projectId, runId }: { projectId: string; runId: string }): WorktreeSession | null => {
      const projectRow = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId) as { path: string } | undefined
      if (!projectRow) return null
      return getSessionForRun(getProjectDb(projectRow.path), runId)
    }
  )

  // ---- runs:submit --------------------------------------------------------
  const startTask = async (projectPath: string, taskId: string, name: string, { modelOverride, startedBy }: { modelOverride?: string; startedBy?: string } = {}): Promise<{ runId: string }> => {
    const projectDb = getProjectDb(projectPath)
    const task = getTask(projectDb, taskId)
    if (task == null) throw new Error(`Task not found: ${taskId}`)

    // Look up project from registry
    const projectRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(task.projectId) as ProjectRow | undefined
    if (!projectRow) throw new Error(`Project not found: ${task.projectId}`)

    // An edit made just before starting the run may not be on disk yet.
    flushAstServices()

    const { config, errors } = parseShopfloorYaml(readFileSync(join(projectRow.path, 'shopfloor.yaml'), 'utf8'), name)
    if (!config || errors.length > 0) {
      throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
    }
    if (!Object.hasOwn(config.pipelines, name)) throw new Error(`This project has no pipeline named "${name}".`)

    // Fire and forget — IPC returns immediately with the runId
    const win = BrowserWindow.getAllWindows()[0]
    if (win == null) throw new Error('No active window to run the pipeline against')

    return submitRun({
      db: projectDb,
      globalDb: db,
      win,
      projectId: projectRow.id,
      projectPath: projectRow.path,
      taskId,
      config,
      pipelineName: name,
      modelOverride,
      startedBy
    })
  }
  ipcMain.handle(
    IPC_CHANNELS.RUNS_SUBMIT,
    // The model is only for this run, and not saved
    async (_event, taskId: string, pipelineName?: string, modelOverride?: string): Promise<{ runId: string }> => {
      const projectPath = taskProjectIndex.get(taskId)
      if (projectPath == null) throw new Error(`Task not found: ${taskId}`)
      return startTask(projectPath, taskId, pipelineName ?? 'default', { modelOverride })
    }
  )

  // ---- evaluation:run -------------------------------------------------------
  // M5-09: runs `pipelineName` once per selected model (2+), each genuinely
  // overridden, through the same submitRun/run-limit/queue machinery as
  // runs:submit above — same project lookup/yaml-parse shape as that handler,
  // deliberately not deduplicated into a shared helper since the two
  // channels' input shapes (taskId vs. projectId+pipelineName+models) differ
  // enough that sharing would obscure more than it'd save.
  ipcMain.handle(
    IPC_CHANNELS.EVALUATION_RUN,
    async (
      _event,
      {
        projectPath,
        projectId,
        pipelineName,
        models
      }: { projectPath: string; projectId: string; pipelineName: string; models: string[] }
    ): Promise<EvaluationRunResult> => {
      const projectDb = getProjectDb(projectPath)

      const yamlPath = join(projectPath, 'shopfloor.yaml')
      const yamlContent = readFileSync(yamlPath, 'utf8')
      const { config, errors } = parseShopfloorYaml(yamlContent, pipelineName)
      if (!config || errors.length > 0) {
        throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
      }

      const win = BrowserWindow.getAllWindows()[0]
      if (win == null) throw new Error('No active window to run the evaluation against')

      return runEvaluation({
        db: projectDb,
        globalDb: db,
        win,
        projectId,
        projectPath,
        config,
        pipelineName: pipelineName ?? 'default',
        models
      })
    }
  )

  // ---- pipeline:load -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_LOAD,
    (_event, { projectPath }: { projectPath: string }): PipelineAST => {
      const win = BrowserWindow.getAllWindows()[0]
      const svc = getAstService(projectPath, (event) => {
        if (win == null) return
        if (event.type === 'updated') sendToWindow(win, IPC_CHANNELS.PIPELINE_UPDATED, projectPath, event.ast)
        else sendToWindow(win, IPC_CHANNELS.PIPELINE_CONFLICT, projectPath, event.conflict)
      })
      return svc.load()
    }
  )

  // ---- pipeline:update -----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_UPDATE,
    (_event, { projectPath, ast }: { projectPath: string; ast: PipelineAST }): void => {
      const svc = getAstService(projectPath, () => undefined)
      svc.update(ast)
    }
  )

  // ---- pipeline:resolve-conflict -------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_RESOLVE_CONFLICT,
    (_event, { projectPath, ast }: { projectPath: string; ast: PipelineAST }): void => {
      const svc = getAstService(projectPath, () => undefined)
      svc.resolveConflict(ast)
    }
  )

  // ---- pipeline:get-source / pipeline:save-source ---------------------------
  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_GET_SOURCE,
    (_event, { projectPath }: { projectPath: string }): string =>
      getAstService(projectPath, () => undefined).getSource()
  )
  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_SAVE_SOURCE,
    (
      _event,
      { projectPath, before, after }: { projectPath: string; before: string; after: string }
    ): SaveSourceResult => getAstService(projectPath, () => undefined).saveSource(before, after)
  )

  // ---- tool-servers ----------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.TOOL_SERVERS_LIST, (_event, { projectPath }: { projectPath: string }) =>
    getAstService(projectPath, () => undefined).load().mcpServers ?? {}
  )
  ipcMain.handle(
    IPC_CHANNELS.TOOL_SERVERS_SAVE,
    (_event, { projectPath, name, definition }: { projectPath: string; name: string; definition: McpServerDefinition }) =>
      getAstService(projectPath, () => undefined).setToolServer(name, definition)
  )
  ipcMain.handle(IPC_CHANNELS.TOOL_SERVERS_REMOVE, (_event, { projectPath, name }: { projectPath: string; name: string }) =>
    getAstService(projectPath, () => undefined).setToolServer(name, null)
  )
  ipcMain.handle(
    IPC_CHANNELS.TOOL_SERVERS_TEST,
    async (_event, { projectPath, name, definition }: { projectPath: string; name: string; definition: McpServerDefinition }): Promise<ToolServerTool[]> => {
      const server = await startToolServer(name, definition, projectPath)
      await server.close()
      return server.tools.map((tool) => ({ name: tool.name, description: tool.description }))
    }
  )

  // ---- pipeline:generate-from-description ----------------------------------
  // M2-06: never throws back to the renderer — `generatePipelineFromDescription`
  // itself catches every failure mode (no provider configured, the call
  // failing, invalid output) and always resolves with a `{ ok, message }`
  // result instead.
  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_GENERATE_FROM_DESCRIPTION,
    async (
      _event,
      { projectPath, description }: { projectPath: string; description: string }
    ): Promise<GeneratePipelineResult> => {
      // Resolve a model to generate with the same way the critic/grading
      // engines already do elsewhere (runner.ts's `maybeRunAutomaticGrading`/
      // `generateChallenge` callers): the active project's own config, the
      // first invoke-model step's model across any of its pipelines —
      // falling back to a reasonable default for a brand new project that
      // hasn't authored any steps yet.
      let model = 'anthropic/claude-sonnet-5-5'
      try {
        const yamlContent = readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8')
        const { config } = parseShopfloorYaml(yamlContent)
        const found = config
          ? (Object.values(config.pipelines)
              .flatMap((p) => p.steps)
              .find((s) => s.type === 'invoke-model') as { model?: string } | undefined)
          : undefined
        if (found?.model) model = found.model
      } catch {
        // No shopfloor.yaml yet, or it's invalid — fall back to the default model.
      }

      return generatePipelineFromDescription(description, model)
    }
  )

  // ---- waves:get-steps ----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.WAVES_GET_STEPS, async (_event, { runId, projectPath }: { runId: string; projectPath: string }) => {
    return getWaveSteps(getProjectDb(projectPath), runId)
  })

  // ---- run:get-messages -----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.RUN_GET_MESSAGES, (_event, { runId, projectPath }: { runId: string; projectPath: string }): AgentMessage[] =>
    getRunMessages(getProjectDb(projectPath), runId)
  )

  // ---- waves:get-summary --------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.WAVES_GET_SUMMARY, async (_event, { runId, projectPath, projectId, pipelineName }: { runId: string; projectPath: string; projectId: string; pipelineName: string }) => {
    return getWaveSummary(getProjectDb(projectPath), runId, projectId, pipelineName)
  })

  // ---- waves:get-step-run-counts (M3-02) -----------------------------------
  ipcMain.handle(
    IPC_CHANNELS.WAVES_GET_STEP_RUN_COUNTS,
    async (_event, { taskId, stepName, projectPath }: { taskId: string; stepName: string; projectPath: string }) => {
      return getActiveRunsAtOrPastStep(getProjectDb(projectPath), taskId, stepName)
    }
  )

  // ---- exercises ---------------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.EXERCISES_OPEN,
    (_event, { projectPath, projectId, runId }: { projectPath: string; projectId: string; runId: string }): Promise<RunExercise> => {
      const row = getProjectDb(projectPath).prepare('SELECT pipeline_name FROM runs WHERE id = ?').get(runId) as
        | { pipeline_name: string | null }
        | undefined
      return openExercise(db, { id: projectId, path: projectPath }, runId, modelOf(projectPath, row?.pipeline_name))
    }
  )
  ipcMain.handle(IPC_CHANNELS.EXERCISES_LIST, (): RunExercise[] => listExercises(db))
  ipcMain.handle(
    IPC_CHANNELS.EXERCISES_SUBMIT,
    (_event, { exerciseId, code }: { exerciseId: string; code: string }): Promise<ExerciseResult> => submitExercise(db, exerciseId, code)
  )
  ipcMain.handle(IPC_CHANNELS.EXERCISES_GET_XP, (): number => getTotalXp(db))

  // ---- recommendations:list -----------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RECOMMENDATIONS_LIST,
    (
      _event,
      { projectPath, projectId, stepName }: { projectPath: string; projectId: string; stepName?: string }
    ): StoredRecommendation[] => {
      return listRecommendations(getProjectDb(projectPath), projectId, stepName)
    }
  )

  // ---- recommendations:dismiss --------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RECOMMENDATIONS_DISMISS,
    (_event, { projectPath, id }: { projectPath: string; id: string }): void => {
      dismissRecommendation(getProjectDb(projectPath), id)
    }
  )

  // ---- grading:run-now ------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GRADING_RUN_NOW,
    async (_event, { projectPath }: { projectPath: string }): Promise<DimensionGrade[]> => {
      const projectDb = getProjectDb(projectPath)
      const runRow = projectDb
        .prepare(
          `SELECT r.id, r.task_id, r.pipeline_name, t.project_id FROM runs r JOIN tasks t ON t.id = r.task_id
           WHERE t.is_evaluation = 0 AND r.status IN ('success', 'failed') ORDER BY r.rowid DESC LIMIT 1`
        )
        .get() as { id: string; task_id: string; pipeline_name: string | null; project_id: string } | undefined
      if (!runRow) return []

      const yamlPath = join(projectPath, 'shopfloor.yaml')
      const { config, errors } = parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
      if (!config || errors.length > 0) {
        throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
      }

      const dimensions = config.improvement_loop.dimensions.map((d) => d.name)
      const pipeline = config.pipelines[runRow.pipeline_name ?? 'default'] as (typeof config.pipelines)[string] | undefined
      const model = pipeline?.steps.find((s) => s.type === 'invoke-model') as
        | { model?: string }
        | undefined
      if (model?.model == null) throw new Error('No invoke-model step found to grade with')

      const transcript = buildTranscript(projectDb, runRow.id)
      const grades = await gradeRun(transcript, dimensions, model.model)
      saveGradeResults(projectDb, runRow.id, grades)

      // What a low grade leads to is the same as after an automatic one.
      const win = BrowserWindow.getAllWindows()[0]
      const where = { db: projectDb, globalDb: db, win, projectId: runRow.project_id, projectPath }
      try {
        await dispatchTriggerActions(
          {
            ...where,
            runId: runRow.id,
            taskId: runRow.task_id,
            model: model.model,
            config,
            tryAgain: () => tryAgain(where, runRow.id)
          },
          config.improvement_loop.dimensions,
          grades
        )
      } catch (err) {
        // Already told in a notification
        if (!(err instanceof LockedRewriteTargetError)) throw err
      }
      return grades
    }
  )

  // ---- grading:get-latest -----------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GRADING_GET_LATEST,
    (_event, { projectPath }: { projectPath: string }): LatestGradeResult | null => {
      const projectDb = getProjectDb(projectPath)
      const runId = getMostRecentGradedRunId(projectDb)
      if (runId == null) return null
      return { runId, grades: getGradesForRun(projectDb, runId) }
    }
  )

  // ---- grading:get-history ---------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GRADING_GET_HISTORY,
    (_event, { projectPath }: { projectPath: string }): DimensionGradeHistory[] => {
      const projectDb = getProjectDb(projectPath)

      const yamlPath = join(projectPath, 'shopfloor.yaml')
      const { config, errors } = parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
      if (!config || errors.length > 0) {
        throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
      }

      // Post-milestone-5 rule-override display ticket: enrich each point
      // with its run's override count here, in the handler, rather than in
      // `getGradeHistory` itself — that function's own `GradeHistoryPoint`
      // (grading-engine.ts) stays untouched since this handler is the only
      // producer of the shared-type shape the renderer actually sees.
      return config.improvement_loop.dimensions.map((d) => ({
        dimension: d.name,
        points: getGradeHistory(projectDb, d.name).map((p) => ({
          ...p,
          overrideCount: getRuleOverridesForRun(projectDb, p.runId).length
        }))
      }))
    }
  )

  // ---- improvement:list-notifications --------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.IMPROVEMENT_LIST_NOTIFICATIONS,
    (_event, { projectPath, projectId }: { projectPath: string; projectId: string }): ImprovementNotification[] => {
      return listNotifications(getProjectDb(projectPath), projectId)
    }
  )

  // ---- improvement:dismiss-notification -------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.IMPROVEMENT_DISMISS_NOTIFICATION,
    (_event, { projectPath, id }: { projectPath: string; id: string }): void => {
      dismissNotification(getProjectDb(projectPath), id)
    }
  )

  // ---- github:status --------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.GITHUB_STATUS, async (): Promise<import('@shared/ipc-types').GithubStatus> => {
    return { connected: await isGithubConnected(), browserSignIn: isBrowserSignInAvailable() }
  })

  // ---- github:start-device-flow -------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_START_DEVICE_FLOW,
    (): Promise<import('@shared/ipc-types').GithubDeviceFlowStart> => {
      return githubStartDeviceFlow()
    }
  )

  // ---- github:poll-device-flow ---------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_POLL_DEVICE_FLOW,
    (_event, { deviceCode }: { deviceCode: string }): Promise<import('@shared/ipc-types').GithubDeviceFlowPollResult> => {
      return githubPollDeviceFlow(deviceCode)
    }
  )

  // ---- github:disconnect ----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.GITHUB_DISCONNECT, (): void => {
    clearGithubToken()
  })

  // ---- github:connect-token -------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.GITHUB_CONNECT_TOKEN, (_event, { token }: { token: string }): Promise<void> => {
    assertNonEmptyString(token, 'token')
    return connectWithToken(token)
  })

  // ---- github:get-project-setup, github:connect-repo, github:create-repo ----
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_GET_PROJECT_SETUP,
    (_event, { projectPath }: { projectPath: string }): Promise<import('@shared/ipc-types').GithubProjectSetup> =>
      getGithubProjectSetup(projectPath)
  )
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_CONNECT_REPO,
    (
      _event,
      { projectPath, repo, openPullRequests }: { projectPath: string; repo: string; openPullRequests: boolean }
    ): Promise<void> => connectGithubRepo(projectPath, repo, openPullRequests)
  )
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_CREATE_REPO,
    (
      _event,
      {
        projectPath,
        name,
        isPrivate,
        openPullRequests
      }: { projectPath: string; name: string; isPrivate: boolean; openPullRequests: boolean }
    ): Promise<void> => createGithubRepo(projectPath, name, isPrivate, openPullRequests)
  )

  // ---- github issues ---------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_LIST_ISSUES,
    (_event, { projectPath, filter }: { projectPath: string; filter?: GithubIssueFilter }): Promise<GithubIssueSummary[]> =>
      listOpenIssues(resolveGithubRepo(projectPath), filter)
  )
  ipcMain.handle(IPC_CHANNELS.GITHUB_LIST_LABELS, (_event, { projectPath }: { projectPath: string }): Promise<string[]> =>
    listIssueLabels(resolveGithubRepo(projectPath))
  )

  // ---- github:list-pull-requests -------------------------------------------
  // M3-04: all of the PR-review handlers below resolve `repo` from the
  // calling project's shopfloor.yaml the same way github:list-issues always
  // has — the renderer only ever has a projectPath, never the raw
  // "owner/repo" string, and the integration layer itself stays
  // project-agnostic (it only knows about a `repo` string + a PR number).
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_LIST_PULL_REQUESTS,
    async (
      _event,
      { projectPath }: { projectPath: string }
    ): Promise<import('@shared/ipc-types').GithubPullRequestSummary[]> => {
      return listOpenPullRequests(resolveGithubRepo(projectPath))
    }
  )

  // ---- github:get-pull-request-diff -----------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_GET_PULL_REQUEST_DIFF,
    async (
      _event,
      { projectPath, prNumber }: { projectPath: string; prNumber: number }
    ): Promise<import('@shared/ipc-types').GithubPullRequestFile[]> => {
      return getPullRequestDiff(resolveGithubRepo(projectPath), prNumber)
    }
  )

  // ---- github:post-review-comment --------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_LIST_REVIEW_COMMENTS,
    async (_event, { projectPath, prNumber }: { projectPath: string; prNumber: number }): Promise<import('@shared/ipc-types').GithubReviewComment[]> =>
      listPullRequestReviewComments(resolveGithubRepo(projectPath), prNumber)
  )
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_POST_REVIEW_COMMENT,
    async (
      _event,
      {
        projectPath,
        prNumber,
        comment
      }: {
        projectPath: string
        prNumber: number
        comment: import('@shared/ipc-types').PostReviewCommentParams
      }
    ): Promise<import('@shared/ipc-types').GithubReviewComment> => {
      return postPullRequestReviewComment(resolveGithubRepo(projectPath), prNumber, comment)
    }
  )

  // ---- github:submit-review ---------------------------------------------------
  // `headRef` (the PR's head branch) maps the review back to the run that
  // produced the PR, same as github:merge-pull-request below. Optional, and a
  // no-op when it matches no run.
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_SUBMIT_REVIEW,
    async (
      _event,
      {
        projectPath,
        prNumber,
        review,
        headRef
      }: {
        projectPath: string
        prNumber: number
        review: import('@shared/ipc-types').SubmitPullRequestReviewParams
        headRef?: string
      }
    ): Promise<import('@shared/ipc-types').GithubReviewResult> => {
      const result = await submitPullRequestReview(resolveGithubRepo(projectPath), prNumber, review)

      const decision = PR_REVIEW_DECISIONS.get(review.event)
      if (decision != null && headRef != null) {
        try {
          const projectDb = getProjectDb(projectPath)
          const runId = getRunIdForBranch(projectDb, headRef)
          if (runId != null) recordPrReviewEvent(projectDb, runId, decision)
        } catch (err) {
          // GitHub already has the review: reporting a failure here would
          // invite the developer to submit it a second time.
          // eslint-disable-next-line no-console
          console.error(`[shopfloor] could not record the review of pull request #${prNumber}:`, err)
        }
      }

      return result
    }
  )

  // ---- github:merge-pull-request -----------------------------------------------
  // M5-02: resolves the run that produced this PR from its head branch name
  // (via `getRunIdForBranch` — `runs.branch_name` already carries the same
  // `shopfloor/run-<id prefix>` convention a worktree's branch is created
  // with) and, on a successful merge, persists the real merge SHA against
  // that run (`run_merges`). `headRef` is optional and a no-op when absent
  // or unmatched (e.g. a PR this app didn't open) — merging still succeeds,
  // it just isn't attributed to a run.
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_MERGE_PULL_REQUEST,
    async (
      _event,
      {
        projectPath,
        prNumber,
        params,
        headRef
      }: {
        projectPath: string
        prNumber: number
        params?: import('@shared/ipc-types').MergePullRequestParams
        headRef?: string
      }
    ): Promise<import('@shared/ipc-types').GithubMergeResult> => {
      const result = await mergePullRequest(resolveGithubRepo(projectPath), prNumber, params ?? {})

      let runId: string | null = null
      if (result.merged && headRef != null) {
        runId = getRunIdForBranch(getProjectDb(projectPath), headRef)
        if (runId != null) {
          recordRunMerge(getProjectDb(projectPath), runId, result.sha)
        }
      }

      return { ...result, runId }
    }
  )

  // ---- runs:list-merged ----------------------------------------------------
  // M5-02: every run with a persisted merge SHA, plus its current
  // held-after-merge flags (manual and/or suggested) — backs the manual
  // "flag as reverted" UI.
  ipcMain.handle(
    IPC_CHANNELS.RUNS_LIST_MERGED,
    (_event, { projectPath }: { projectPath: string }): import('@shared/ipc-types').MergedRunSummary[] => {
      const projectDb = getProjectDb(projectPath)
      return listMergedRuns(projectDb).map((run) => ({
        ...run,
        flags: getHeldAfterMergeFlags(projectDb, run.runId)
      }))
    }
  )

  // ---- runs:flag-held-after-merge -------------------------------------------
  // M5-02: the manual "flag this merged PR as reverted/fixed later" action —
  // takes effect immediately (source='manual', status='active'), distinct
  // from the git-blame-derived suggested path which requires confirmation.
  ipcMain.handle(
    IPC_CHANNELS.RUNS_FLAG_HELD_AFTER_MERGE,
    (
      _event,
      { projectPath, runId, rationale }: { projectPath: string; runId: string; rationale?: string }
    ): import('@shared/ipc-types').HeldAfterMergeFlag => {
      return flagHeldAfterMergeManually(getProjectDb(projectPath), runId, rationale ?? null)
    }
  )

  // ---- held-after-merge:list-pending -----------------------------------------
  // M5-02: suggested attributions still awaiting developer confirm/reject.
  ipcMain.handle(
    IPC_CHANNELS.HELD_AFTER_MERGE_LIST_PENDING,
    (_event, { projectPath }: { projectPath: string }): import('@shared/ipc-types').PendingMergeAttributionSuggestion[] => {
      return getPendingSuggestions(getProjectDb(projectPath))
    }
  )

  // ---- rule-overrides:list-for-run --------------------------------------
  // Post-milestone-5 rule-override display ticket: read-only surface for
  // every override recorded against a run — survives reload (reads the DB,
  // not the in-session `overrideNotes` map `GraphCanvas.tsx` keeps live).
  ipcMain.handle(
    IPC_CHANNELS.RULE_OVERRIDES_LIST_FOR_RUN,
    (
      _event,
      { projectPath, runId }: { projectPath: string; runId: string }
    ): import('@shared/ipc-types').RuleOverride[] => {
      return getRuleOverridesForRun(getProjectDb(projectPath), runId)
    }
  )

  // ---- held-after-merge:confirm ----------------------------------------------
  // M5-02: developer confirms a suggested attribution — moves it to
  // 'confirmed', now counted as held by every metric read path.
  ipcMain.handle(
    IPC_CHANNELS.HELD_AFTER_MERGE_CONFIRM,
    (_event, { projectPath, id }: { projectPath: string; id: string }): void => {
      confirmSuggestedFlag(getProjectDb(projectPath), id)
    }
  )

  // ---- held-after-merge:reject -----------------------------------------------
  // M5-02: developer rejects a suggested attribution — discarded, not
  // applied. Kept as status='rejected' for audit, excluded from every metric
  // read path (see held-after-merge.ts's isHeldAfterMerge).
  ipcMain.handle(
    IPC_CHANNELS.HELD_AFTER_MERGE_REJECT,
    (_event, { projectPath, id }: { projectPath: string; id: string }): void => {
      rejectSuggestedFlag(getProjectDb(projectPath), id)
    }
  )

  // ---- rewrite-skill-proposals:list ------------------------------------------
  // M5-10: every proposal for the project (most recent first) — the
  // approval-gate UI's full list, pending ones shown first by the renderer.
  ipcMain.handle(
    IPC_CHANNELS.REWRITE_SKILL_PROPOSALS_LIST,
    (
      _event,
      { projectPath, projectId }: { projectPath: string; projectId: string }
    ): import('@shared/ipc-types').RewriteSkillProposal[] => {
      return listRewriteSkillProposals(getProjectDb(projectPath), projectId)
    }
  )

  // ---- rewrite-skill-proposals:approve ---------------------------------------
  // M5-10: writes the proposed `newContent` to `targetPath` and marks the
  // proposal resolved — the only place this file write happens.
  /** The answer to a skill change can be what a second try was waiting for. */
  const afterAnswer = async (projectPath: string, proposal: RewriteSkillProposal): Promise<{ tryingAgain: boolean }> => {
    const projectDb = getProjectDb(projectPath)
    const runId = runToTryAgain(projectDb, proposal)
    if (runId == null) return { tryingAgain: false }
    try {
      await tryAgain({ db: projectDb, globalDb: db, win: BrowserWindow.getAllWindows()[0], projectId: proposal.projectId, projectPath }, runId)
    } catch (err) {
      throw new Error(`Your answer is saved, but the task could not start again. ${err instanceof Error ? err.message : String(err)}`)
    }
    recordTriggerAction(projectDb, runId, proposal.dimension, 'retry_task')
    return { tryingAgain: true }
  }

  ipcMain.handle(
    IPC_CHANNELS.REWRITE_SKILL_PROPOSALS_APPROVE,
    (
      _event,
      { projectPath, id }: { projectPath: string; id: string }
    ): Promise<{ tryingAgain: boolean }> => {
      return afterAnswer(projectPath, approveRewriteSkillProposal(getProjectDb(projectPath), id))
    }
  )

  // ---- rewrite-skill-proposals:reject ----------------------------------------
  // M5-10: discards the proposal — status='rejected', nothing written.
  ipcMain.handle(
    IPC_CHANNELS.REWRITE_SKILL_PROPOSALS_REJECT,
    (
      _event,
      { projectPath, id }: { projectPath: string; id: string }
    ): Promise<{ tryingAgain: boolean }> => {
      return afterAnswer(projectPath, rejectRewriteSkillProposal(getProjectDb(projectPath), id))
    }
  )

  // ---- metrics:get-pipeline ---------------------------------------------
  // M5-03: effectiveness/efficiency metrics, per pipeline and per node
  // within it. See `metrics-service.ts`'s top comment for the "which
  // pipeline produced this run" proxy caveat (project-wide proxy, not a true
  // per-pipeline filter, pending a schema fix — see
  // .context/questions/2026-12-24T02-00-backend-to-pm-pipeline-attribution.md).
  ipcMain.handle(
    IPC_CHANNELS.METRICS_GET_PIPELINE,
    (
      _event,
      { projectPath, projectId, pipelineName }: { projectPath: string; projectId: string; pipelineName: string }
    ): import('@shared/ipc-types').PipelineMetrics => {
      return getPipelineMetrics(getProjectDb(projectPath), projectId, pipelineName)
    }
  )

  // ---- github:get-check-runs -------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_GET_CHECK_RUNS,
    async (
      _event,
      { projectPath, ref }: { projectPath: string; ref: string }
    ): Promise<import('@shared/ipc-types').GithubCheckRun[]> => {
      return getCommitCheckRuns(resolveGithubRepo(projectPath), ref)
    }
  )

  // ---- github:get-deployment-statuses -----------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_GET_DEPLOYMENT_STATUSES,
    async (
      _event,
      { projectPath, ref }: { projectPath: string; ref: string }
    ): Promise<import('@shared/ipc-types').GithubDeploymentStatus[]> => {
      return getDeploymentStatuses(resolveGithubRepo(projectPath), ref)
    }
  )

  // ---- github:get-pull-request-checks-summary -----------------------------------
  // M3-05: built for the Hub's (M3-07) "needs you" list — one call that
  // resolves the PR's head SHA once and returns checks + deploys together
  // with a pre-computed `hasFailure`, so the Hub can query every open PR
  // cheaply instead of making two calls per PR and re-deriving the failure
  // rule in the renderer.
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_GET_PULL_REQUEST_CHECKS_SUMMARY,
    async (
      _event,
      { projectPath, prNumber }: { projectPath: string; prNumber: number }
    ): Promise<import('@shared/ipc-types').GithubPullRequestChecksSummary> => {
      return getPullRequestChecksSummary(resolveGithubRepo(projectPath), prNumber)
    }
  )

  // ---- github:generate-pr-comprehension-question -----------------------------
  // M3-09: like `pipeline:generate-from-description`/`library:suggest-content`,
  // never throws back to the renderer — `generatePrComprehensionQuestion`
  // itself catches every failure mode and always resolves with a
  // `{ ok, message }`-shaped result. `prTitle` comes from the renderer's
  // already-fetched `GithubPullRequestSummary` rather than re-fetching it
  // here, since the only other way to get a PR's title is the same lookup
  // `listOpenPullRequests` already did for the caller.
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_GENERATE_PR_COMPREHENSION_QUESTION,
    async (
      _event,
      {
        projectPath,
        prNumber,
        prTitle
      }: { projectPath: string; prNumber: number; prTitle: string }
    ): Promise<import('@shared/ipc-types').GeneratePrComprehensionQuestionResult> => {
      // Same model resolution as `pipeline:generate-from-description`/
      // `library:suggest-content`: the active project's own config if we
      // have one to read, falling back to a reasonable default.
      let model = 'anthropic/claude-sonnet-5-5'
      try {
        const yamlContent = readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8')
        const { config } = parseShopfloorYaml(yamlContent)
        const found = config
          ? (Object.values(config.pipelines)
              .flatMap((p) => p.steps)
              .find((s) => s.type === 'invoke-model') as { model?: string } | undefined)
          : undefined
        if (found?.model) model = found.model
      } catch {
        // No shopfloor.yaml yet, or it's invalid — fall back to the default model.
      }

      return generatePrComprehensionQuestion(resolveGithubRepo(projectPath), prNumber, prTitle, model)
    }
  )

  // ---- github:check-pr-comprehension-answer -----------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_CHECK_PR_COMPREHENSION_ANSWER,
    (
      _event,
      { questionId, choiceId }: { questionId: string; choiceId: string }
    ): import('@shared/ipc-types').CheckPrComprehensionAnswerResult => {
      return checkPrComprehensionAnswer(questionId, choiceId)
    }
  )

  // ---- run:resolve-gate -------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RUN_RESOLVE_GATE,
    (_event, payload: import('@shared/ipc-types').GateDecisionPayload): boolean => {
      return resolveGate(payload.runId, payload.stepName, payload.decision, {
        reason: payload.reason,
        redirectEdgeId: payload.redirectEdgeId,
        humanResolvedPassed: payload.humanResolvedPassed
      })
    }
  )

  // ---- run:stop -----------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RUN_STOP,
    (_event, { runId, projectPath }: { runId: string; projectPath: string }): boolean => {
      return stopRun(getProjectDb(projectPath), runId)
    }
  )

  // ---- run:open-work / run:delete-work: the work a run saved ---
  ipcMain.handle(
    IPC_CHANNELS.RUN_LIST_FILES,
    (_event, { runId, projectPath }: { runId: string; projectPath: string }): Promise<RunFile[]> =>
      listRunFiles(getProjectDb(projectPath), projectPath, runId)
  )
  ipcMain.handle(
    IPC_CHANNELS.RUN_OPEN_WORK,
    async (_event, { runId, projectPath }: { runId: string; projectPath: string }): Promise<void> => {
      const folder = await checkOutRunWork(getProjectDb(projectPath), projectPath, runId)
      const problem = await shell.openPath(folder)
      if (problem !== '') throw new Error(`The work is in ${folder}, but the folder could not be opened: ${problem}`)
    }
  )
  ipcMain.handle(
    IPC_CHANNELS.RUN_DELETE_WORK,
    (_event, { runId, projectPath }: { runId: string; projectPath: string }): Promise<void> =>
      deleteUnfinishedWork(getProjectDb(projectPath), projectPath, runId)
  )

  // ---- run:add-to-project ----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RUN_ADD_TO_PROJECT,
    (_event, { runId, projectPath }: { runId: string; projectPath: string }): Promise<string> =>
      addRunToProject(getProjectDb(projectPath), projectPath, runId)
  )

  // ---- run:get-active-pauses (M3-07b) --------------------------------------
  // Read-only, project-scoped — every currently-active (unresolved) pause
  // across the project's runs, for the Hub's "needs you" list.
  ipcMain.handle(
    IPC_CHANNELS.RUN_GET_ACTIVE_PAUSES,
    (_event, { projectId, projectPath }: { projectId: string; projectPath: string }): import('@shared/ipc-types').RunPause[] => {
      return getActivePausesForProject(getProjectDb(projectPath), projectId)
    }
  )

  // ---- starts ---------------------------------------------------------------
  // Pipelines that start without a person. See pipeline/automatic-starts.ts.
  const dbOfProject = (projectId: string): Database.Database => {
    const row = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId) as { path: string } | undefined
    if (row == null) throw new Error(`Project not found: ${projectId}`)
    return getProjectDb(row.path)
  }
  ipcMain.handle(IPC_CHANNELS.STARTS_LIST, (_event, projectId: string): AutomaticStart[] =>
    listAutomaticStarts(dbOfProject(projectId))
  )
  ipcMain.handle(IPC_CHANNELS.STARTS_SET_ON, (_event, start: AutomaticStartRef, on: boolean): void =>
    setAutomaticStartOn(dbOfProject(start.projectId), start.pipelineName, start.entryPointId, on)
  )
  ipcMain.handle(
    IPC_CHANNELS.STARTS_ANSWER,
    (_event, start: AutomaticStartRef, run: boolean): Promise<void> =>
      automaticStarts.answer(start.projectId, start.pipelineName, start.entryPointId, run)
  )
  ipcMain.handle(IPC_CHANNELS.STARTS_RENAME_PIPELINE, (_event, projectId: string, from: string, to: string): void =>
    renameAutomaticStarts(dbOfProject(projectId), from, to)
  )

  // ---- runs:get-limit ---------------------------------------------------
  // M3 Phase G: pure wiring over run-concurrency-service's getRunLimit — no
  // new business logic here (see that module for the storage/default logic).
  ipcMain.handle(IPC_CHANNELS.RUNS_GET_LIMIT, (_event, { projectPath }: { projectPath: string }): number => {
    return getRunLimit(getProjectDb(projectPath))
  })

  // ---- runs:set-limit ---------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RUNS_SET_LIMIT,
    (_event, { projectPath, limit }: { projectPath: string; limit: number }): void => {
      setRunLimit(getProjectDb(projectPath), limit)
    }
  )

  // ---- tech debt ----------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.TECH_DEBT_GET, (_event, { projectPath }: { projectPath: string }): TechDebt =>
    getTechDebt(getProjectDb(projectPath), projectPath)
  )
  ipcMain.handle(IPC_CHANNELS.TECH_DEBT_CHECK, async (_event, { projectPath }: { projectPath: string }): Promise<TechDebt> => {
    const projectDb = getProjectDb(projectPath)
    await checkTechDebt(projectDb, projectPath)
    return getTechDebt(projectDb, projectPath)
  })
  ipcMain.handle(IPC_CHANNELS.TECH_DEBT_GET_TOOLING, (_event, { projectPath }: { projectPath: string }): ToolingConfig =>
    projectTools(getProjectDb(projectPath), projectPath)
  )

  // ---- tech-debt:save-tooling -------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.TECH_DEBT_SAVE_TOOLING,
    (_event, { projectPath, config }: { projectPath: string; config: ToolingConfig }): void => {
      saveToolingConfig(getProjectDb(projectPath), config)
    }
  )

  // ---- settings:set-theme -------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.SETTINGS_SET_THEME, (_event, theme: 'light' | 'dark' | 'system'): void => {
    db.prepare(`INSERT INTO settings (key, value) VALUES ('theme', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(theme)
  })

  // ---- settings:get-theme -------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET_THEME, (): 'light' | 'dark' | 'system' => {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('theme') as
      | { value: string }
      | undefined
    const val = row?.value ?? 'system'
    return val as 'light' | 'dark' | 'system'
  })

  // ---- settings:set-experience-level ---------------------------------------
  // Global (not per-project) — see M2-05. Reuses the same `settings` key/value
  // table as theme rather than a dedicated table, since it's a single scalar.
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_SET_EXPERIENCE_LEVEL,
    (_event, level: import('@shared/ipc-types').ExperienceLevel): void => {
      db.prepare(`INSERT INTO settings (key, value) VALUES ('experience_level', ?)
                  ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(level)
    }
  )

  // ---- settings:get-experience-level ---------------------------------------
  // Returns null (not a default level) when unanswered — ProjectSetupWizard
  // uses null specifically to decide whether to show the question at all, so
  // collapsing "unanswered" into the skip-default here would break that.
  ipcMain.handle(
    IPC_CHANNELS.SETTINGS_GET_EXPERIENCE_LEVEL,
    (): import('@shared/ipc-types').ExperienceLevel | null => {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('experience_level') as
        | { value: string }
        | undefined
      return (row?.value as import('@shared/ipc-types').ExperienceLevel | undefined) ?? null
    }
  )

  // ---- app:get-version ------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.APP_GET_VERSION, (): string => {
    return app.getVersion()
  })
  ipcMain.handle(IPC_CHANNELS.APP_GET_SYSTEM, systemName)

  // ---- update:check / update:download / update:install -----------------------
  ipcMain.handle(IPC_CHANNELS.UPDATE_CHECK, async (): Promise<UpdateCheckResult> => {
    return checkForUpdate(app.getVersion())
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_DOWNLOAD, async (): Promise<void> => {
    await downloadUpdate()
  })

  ipcMain.handle(IPC_CHANNELS.UPDATE_INSTALL, (): void => {
    quitAndInstall()
  })

  // ---- images:read ----------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.IMAGES_READ, (_event, { filePath }: { filePath: string }): string => readStoredImage(filePath))

  // ---- rules:draft-from-text -----------------------------------------------
  // Pattern-matching classification only (M1-05) — no LLM call. Pure, so no
  // project/pipeline lookup needed; the node id is accepted for future,
  // more context-aware classification (see rule-authoring.ts).
  ipcMain.handle(
    IPC_CHANNELS.RULES_DRAFT_FROM_TEXT,
    (_event, { nodeId, sentence }: { nodeId: string; sentence: string }): RuleDraft => {
      return classifyRuleText(sentence, { nodeId })
    }
  )

  // ---- run:manual-takeover ------------------------------------------------
  // M1-07: pauses any step for a person to do, also one that is running.
  // Resolved like any other stop gate, through `run:resolve-gate`.
  ipcMain.handle(
    IPC_CHANNELS.RUN_MANUAL_TAKEOVER,
    (_event, { runId, step }: { runId: string; step: string }): void => {
      requestManualTakeover(runId, step)
    }
  )

  const listProjects = (): Array<{ id: string; name: string; path: string }> => db.prepare('SELECT id, name, path FROM projects').all() as Array<{ id: string; name: string; path: string }>
  registerToolLibraryHandlers(listProjects)
  registerSchematicHandlers(listProjects, (project, runId) => getSessionForRun(getProjectDb(project), runId)?.path)
  registerCaptureHandlers(listProjects)
  registerBoardHandlers((projectId) => openProject(projectId).projectDb)
  registerAuthorizedTargetsHandlers(listProjects)
  registerToolLessonHandlers(db, listProjects)
  registerRunSpaceHandlers(listProjects)
  registerVaultHandlers(listProjects)

  // ---- library:list-items --------------------------------------------------
  // Global library (skills/rules/prompts/personas/tools) — reads the app-level
  // registry DB (`db`), never a per-project DB.
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_LIST_ITEMS,
    (_event, { kind }: { kind?: LibraryItemKind } = {}): LibraryItem[] => {
      if (kind !== undefined) assertValidLibraryItemKind(kind)
      return listLibraryItems(db, kind)
    }
  )

  // ---- library:get-item -----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_GET_ITEM,
    (_event, { id }: { id: string }): LibraryItem | null => {
      return getLibraryItem(db, id) ?? null
    }
  )

  // ---- library:create-item --------------------------------------------------
  // Validates `kind`/`name`/`content` before ever reaching
  // `createLibraryItem` — the DB's CHECK constraint and unique (kind, name)
  // index are backstops, not this validation layer.
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_CREATE_ITEM,
    (_event, { input }: { input: CreateLibraryItemInput }): LibraryItem => {
      assertValidLibraryItemKind(input?.kind)
      assertNonEmptyString(input?.name, 'name')
      assertNonEmptyString(input?.content, 'content')
      return createLibraryItem(db, { kind: input.kind, name: input.name, content: input.content })
    }
  )

  // ---- library:update-item --------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_UPDATE_ITEM,
    (_event, { id, content, version }: { id: string; content: string; version: number }): LibraryItem => {
      assertNonEmptyString(content, 'content')
      return updateLibraryItem(db, id, content, version)
    }
  )

  // ---- library:list-projects / take-new-version -------------------------------
  ipcMain.handle(IPC_CHANNELS.LIBRARY_LIST_PROJECTS, (_event, { itemId }: { itemId: string }): LibraryItemInProject[] => {
    const rows = db.prepare('SELECT * FROM projects ORDER BY name').all() as ProjectRow[]
    // Without the ones a course runs its code tasks in, which nobody added
    const added = rows.filter((row) => !row.path.startsWith(courseSandboxRootDir() + sep))
    return listProjectsWithItem(added, itemId, getProjectDb)
  })
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_TAKE_NEW_VERSION,
    (
      _event,
      { projectPath, copy, version }: { projectPath: string; copy: LocalLibraryCopy; version: number }
    ): LocalLibraryCopy => takeNewVersion(db, getProjectDb(projectPath), copy, version)
  )

  // ---- library:list-local-copies ----------------------------------------------
  // Project-scoped: reads a project's own `library_item_copies`. Never
  // touches the global item or any other project's copies (AC #1).
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_LIST_LOCAL_COPIES,
    (
      _event,
      { projectPath, kind }: { projectPath: string; kind?: LibraryItemKind }
    ): LocalLibraryCopy[] => {
      if (kind !== undefined) assertValidLibraryItemKind(kind)
      return listLocalCopies(getProjectDb(projectPath), kind)
    }
  )

  // ---- library:get-local-copy -------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_GET_LOCAL_COPY,
    (_event, { projectPath, copyId }: { projectPath: string; copyId: string }): LocalLibraryCopy | null => {
      return getLocalCopy(getProjectDb(projectPath), copyId) ?? null
    }
  )

  // ---- library:copy-item-into-project ------------------------------------------
  // Takes a snapshot of the global item at its current version into this
  // project's own copy. Reads the global item but only ever writes to the
  // calling project's DB.
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_COPY_ITEM_INTO_PROJECT,
    (_event, { projectPath, itemId }: { projectPath: string; itemId: string }): LocalLibraryCopy => {
      const projectDb = getProjectDb(projectPath)
      // A second copy under the same name would hide the first
      return newestCopy(projectDb, itemId) ?? copyLibraryItemIntoProject(db, projectDb, itemId)
    }
  )

  // ---- library:update-local-copy -----------------------------------------------
  // Edits only this project's local copy — never the global item or any
  // other project's copy (AC #1). Non-empty content is validated here before
  // the write; the service marks the copy dirty.
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_UPDATE_LOCAL_COPY,
    (
      _event,
      { projectPath, copyId, content }: { projectPath: string; copyId: string; content: string }
    ): LocalLibraryCopy => {
      assertNonEmptyString(content, 'content')
      return updateLocalCopy(getProjectDb(projectPath), copyId, content)
    }
  )

  // ---- library:publish-local-copy-back ------------------------------------------
  // The only path that pushes a local edit back to the global item — never
  // triggered implicitly by `library:update-local-copy` (AC #2). Bumps the
  // global item's version and clears this copy's dirty flag.
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_PUBLISH_LOCAL_COPY_BACK,
    (
      _event,
      { projectPath, copyId }: { projectPath: string; copyId: string }
    ): { item: LibraryItem; copy: LocalLibraryCopy } => {
      return publishLocalCopyBack(db, getProjectDb(projectPath), copyId)
    }
  )

  // ---- library:pick-import-directory ---------------------------------------
  // A plain folder chooser for config import (M2-04) — unlike
  // dialog:open-project, this never registers a Project row. Just returns
  // the chosen path, or null if the dialog was cancelled.
  ipcMain.handle(IPC_CHANNELS.LIBRARY_PICK_IMPORT_DIRECTORY, async (): Promise<string | null> => {
    return pickPath({ properties: ['openDirectory'] })
  })

  // ---- library:import-claude-directory --------------------------------------
  // Parses a `.claude/` directory into draft items for review only — never
  // calls library:create-item itself (AC: nothing is kept without developer
  // review). A malformed/unreadable file inside it is skipped with a reason
  // by config-import.ts, not a hard failure of the whole import (AC #2).
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_IMPORT_CLAUDE_DIRECTORY,
    (_event, { dirPath }: { dirPath: string }): ConfigImportDraft[] => {
      assertNonEmptyString(dirPath, 'dirPath')
      return importClaudeDirectory(dirPath)
    }
  )

  // ---- library:import-cursor-directory ---------------------------------------
  // Same draft-only contract as above, for `.cursor/rules/*` + `.cursorrules`.
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_IMPORT_CURSOR_DIRECTORY,
    (_event, { dirPath }: { dirPath: string }): ConfigImportDraft[] => {
      assertNonEmptyString(dirPath, 'dirPath')
      return importCursorDirectory(dirPath)
    }
  )

  // ---- library:commit-import -----------------------------------------------
  // The only path that actually lands config-import drafts anywhere: called
  // explicitly, after developer review, with only the checked items. Loops
  // each through the existing M2-03 library:create-item logic (and
  // library:copy-item-into-project's logic too, when a target project is
  // given) directly against the service layer. One item failing (e.g. a
  // duplicate (kind, name)) is recorded in `failed` and does not abort the
  // rest — the same "one bad one doesn't sink the batch" rule as import.
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_COMMIT_IMPORT,
    (
      _event,
      { items, targetProjectPath }: { items: ConfigImportCommitInput[]; targetProjectPath?: string }
    ): ConfigImportCommitResult => {
      const committed: ConfigImportCommitResult['committed'] = []
      const failed: ConfigImportCommitResult['failed'] = []

      for (const draft of items ?? []) {
        try {
          assertValidLibraryItemKind(draft?.kind)
          assertNonEmptyString(draft?.name, 'name')
          assertNonEmptyString(draft?.content, 'content')
          const item = createLibraryItem(db, { kind: draft.kind, name: draft.name, content: draft.content })
          const copy = targetProjectPath
            ? copyLibraryItemIntoProject(db, getProjectDb(targetProjectPath), item.id)
            : undefined
          committed.push({ name: draft.name, kind: draft.kind, item, copy })
        } catch (err) {
          failed.push({
            name: typeof draft?.name === 'string' ? draft.name : '(unknown)',
            kind: typeof draft?.kind === 'string' ? draft.kind : '(unknown)',
            reason: err instanceof Error ? err.message : String(err)
          })
        }
      }

      return { committed, failed }
    }
  )

  // ---- library:suggest-content ----------------------------------------------
  // M2-10: the library editor's writing assistant. Like
  // `pipeline:generate-from-description`, this never throws back to the
  // renderer — `suggestLibraryContent` itself catches every failure mode and
  // always resolves with a `{ ok, message }`-shaped result. It only ever
  // *proposes* content; nothing is saved here (AC: an assistant suggestion is
  // never applied without an explicit developer approval step — that gate
  // lives in the renderer, which calls `library:update-local-copy` itself,
  // only on an explicit "Apply").
  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_SUGGEST_CONTENT,
    async (
      _event,
      {
        kind,
        currentContent,
        instruction,
        projectPath
      }: { kind: LibraryItemKind; currentContent: string; instruction: string; projectPath?: string }
    ): Promise<SuggestLibraryContentResult> => {
      assertValidLibraryItemKind(kind)
      assertNonEmptyString(instruction, 'instruction')

      // Same model resolution as `pipeline:generate-from-description`: the
      // active project's own config if we have one to read, falling back to
      // a reasonable default (the editor can be opened on a global item with
      // no project context at all).
      let model = 'anthropic/claude-sonnet-5-5'
      if (projectPath) {
        try {
          const yamlContent = readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8')
          const { config } = parseShopfloorYaml(yamlContent)
          const found = config
            ? (Object.values(config.pipelines)
                .flatMap((p) => p.steps)
                .find((s) => s.type === 'invoke-model') as { model?: string } | undefined)
            : undefined
          if (found?.model) model = found.model
        } catch {
          // No shopfloor.yaml yet, or it's invalid — fall back to the default model.
        }
      }

      return suggestLibraryContent(kind, currentContent ?? '', instruction, model)
    }
  )

  // ---- terminal:open ---------------------------------------------------
  // M4-04: opens one independent PTY session, scoped to whatever `cwd` the
  // renderer passes in (a run's worktree path, or the project's main
  // checkout — the renderer's `TerminalPane` decides which, this handler
  // just spawns there). Streams output back over TERMINAL_DATA, keyed by
  // the returned sessionId, same per-chunk `webContents.send` pattern as
  // RUN_MESSAGE.
  ipcMain.handle(
    IPC_CHANNELS.TERMINAL_OPEN,
    (
      event,
      { cwd, cols, rows }: { cwd: string; cols?: number; rows?: number }
    ): { sessionId: string } => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getAllWindows()[0]

      const sessionId = openSession({
        cwd,
        cols,
        rows,
        onData: (data) => {
          sendTo(win, IPC_CHANNELS.TERMINAL_DATA, { sessionId, data })
        },
        onExit: (exitCode) => {
          sendTo(win, IPC_CHANNELS.TERMINAL_EXIT, { sessionId, exitCode })
        }
      })

      return { sessionId }
    }
  )

  // ---- terminal:write -----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.TERMINAL_WRITE,
    (_event, { sessionId, data }: { sessionId: string; data: string }): void => {
      writeToSession(sessionId, data)
    }
  )

  // ---- terminal:resize ------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.TERMINAL_RESIZE,
    (_event, { sessionId, cols, rows }: { sessionId: string; cols: number; rows: number }): void => {
      resizeSession(sessionId, cols, rows)
    }
  )

  // ---- terminal:close -----------------------------------------------------
  // Kills only this session's own PTY — every other open terminal (its own
  // independent process, per the module's design) is unaffected.
  ipcMain.handle(
    IPC_CHANNELS.TERMINAL_CLOSE,
    (_event, { sessionId }: { sessionId: string }): void => {
      closeSession(sessionId)
    }
  )

  // ---- files:list -----------------------------------------------------
  // M4-05: file tree for the in-app code editor, scoped to `rootPath` (a
  // run's worktree, or the project's main checkout — the renderer decides
  // which). See `file-service.ts`'s header comment for the scoping/conflict
  // design.
  ipcMain.handle(
    IPC_CHANNELS.FILES_LIST,
    (_event, { rootPath }: { rootPath: string }): FileTreeNode[] => {
      return listTree(rootPath)
    }
  )

  // ---- files:read -----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.FILES_READ,
    (_event, { rootPath, path }: { rootPath: string; path: string }): FileReadResult => {
      return readScopedFile(rootPath, path)
    }
  )

  // ---- files:read-at-head -----------------------------------------------
  // Resolves the design doc's flagged-open "diff source" question: the
  // DiffEditor's left/original side is this file's content at the worktree's
  // git HEAD, via `git show HEAD:<path>` (same git-shell-out convention as
  // `worktree/manager.ts`). `content: null` means the file isn't tracked at
  // HEAD (new/untracked) — the renderer treats that as "everything is an
  // addition" rather than an error.
  ipcMain.handle(
    IPC_CHANNELS.FILES_READ_AT_HEAD,
    async (_event, { rootPath, path }: { rootPath: string; path: string }): Promise<FileHeadReadResult> => {
      const content = await readFileAtHead(rootPath, path)
      return { content }
    }
  )

  // ---- files:write ------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.FILES_WRITE,
    (_event, { rootPath, path, content }: { rootPath: string; path: string; content: string }): void => {
      writeScopedFile(rootPath, path, content)
    }
  )

  // ---- files:create -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.FILES_CREATE,
    (_event, { rootPath, path, kind }: { rootPath: string; path: string; kind: FileCreateKind }): void => {
      createScopedFile(rootPath, path, kind)
    }
  )

  // ---- files:delete -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.FILES_DELETE,
    (_event, { rootPath, path }: { rootPath: string; path: string }): void => {
      deleteScopedFile(rootPath, path)
    }
  )

  // ---- files:rename -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.FILES_RENAME,
    (_event, { rootPath, oldPath, newPath }: { rootPath: string; oldPath: string; newPath: string }): void => {
      renameScopedFile(rootPath, oldPath, newPath)
    }
  )

  // ---- files:watch / files:unwatch -----------------------------------------
  // Watches one open file for external disk changes (an agent run touching
  // it, a teammate's edit, etc.) and streams FILES_CHANGED back — the
  // renderer decides whether that's a silent refresh (no local unsaved
  // edits) or a conflict (reusing `PipelineBuilder.tsx`'s disk-conflict
  // banner pattern, generalized for an arbitrary path).
  ipcMain.handle(
    IPC_CHANNELS.FILES_WATCH,
    (event, { rootPath, path }: { rootPath: string; path: string }): void => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getAllWindows()[0]
      watchFile(rootPath, path, (watchedRoot, watchedPath, content) => {
        sendTo(win, IPC_CHANNELS.FILES_CHANGED, { rootPath: watchedRoot, path: watchedPath, content })
      })
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.FILES_UNWATCH,
    (_event, { rootPath, path }: { rootPath: string; path: string }): void => {
      unwatchFile(rootPath, path)
    }
  )

  // ---- dev-server:get-output ----------------------------------------------
  // M4-08: scrollback buffer for a dev-server session's stdout/stderr (see
  // `dev-server.ts`'s own bounded-buffer note) — lets a Logs pane opened
  // after output has already started show everything still buffered, not
  // only chunks that arrive after it watches.
  ipcMain.handle(
    IPC_CHANNELS.DEV_SERVER_GET_OUTPUT,
    (_event, { worktreeSessionId }: { worktreeSessionId: string }): DevServerOutputChunk[] => {
      return getDevServerOutputBuffer(worktreeSessionId)
    }
  )

  // ---- dev-server:watch / dev-server:unwatch -------------------------------
  // Streams new stdout/stderr chunks over DEV_SERVER_DATA as they arrive,
  // keyed by worktreeSessionId — same watch/unwatch + streamed-event pattern
  // as files:watch/files:unwatch/files:changed, since the dev server's own
  // lifecycle is independent of whether a Logs pane is open watching it.
  ipcMain.handle(
    IPC_CHANNELS.DEV_SERVER_WATCH,
    (event, { worktreeSessionId }: { worktreeSessionId: string }): void => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getAllWindows()[0]
      watchDevServerOutput(worktreeSessionId, (chunk) => {
        sendTo(win, IPC_CHANNELS.DEV_SERVER_DATA, { worktreeSessionId, ...chunk })
      })
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.DEV_SERVER_UNWATCH,
    (_event, { worktreeSessionId }: { worktreeSessionId: string }): void => {
      unwatchDevServerOutput(worktreeSessionId)
    }
  )

  // ---- dev-server:get-status -----------------------------------------------
  // M4-07: live-preview pane's status query — port + running/not for a
  // worktree's dev server, wrapping `getDevServerStatus` (new in dev-server.ts
  // for this ticket; `getDevServerSession` already existed from M4-06 but
  // doesn't expose `status`, which the preview pane needs to know whether the
  // iframe should load at all). Keyed by `projectPath` + `worktreeSessionId`
  // like the other per-project-db handlers in this file (e.g.
  // `projects:register`'s `getProjectDb(projectPath)` call above).
  ipcMain.handle(
    IPC_CHANNELS.DEV_SERVER_GET_STATUS,
    (
      _event,
      { projectPath, worktreeSessionId }: { projectPath: string; worktreeSessionId: string }
    ): DevServerStatus | null => {
      const projectDb = getProjectDb(projectPath)
      return getDevServerStatus(projectDb, worktreeSessionId)
    }
  )

  // ---- dev-server:start (QA fix round) -------------------------------------
  // `startDevServer`/`stopDevServer` (M4-06) were correct and unit-tested but
  // never wired to anything reachable from the shipped app — only the
  // get-output/watch/unwatch/get-status channels above existed, so
  // `dev_server_sessions.status` could never actually become 'running'
  // outside a test. This is the Preview pane's missing Start control.
  //
  // `startDevServer` needs `config` and `baseEnv`, neither of which is
  // persisted anywhere keyed by `worktreeSessionId` — `createWorktree`
  // builds both once, at worktree-creation time, then discards them. Rather
  // than invent new storage, both are re-derived the same way `createWorktree`
  // itself builds them: `config` by re-reading the project's shopfloor.yaml
  // (same read-then-parse pattern every other handler in this file already
  // uses, e.g. `runs:submit` above), `baseEnv` from the worktree session's
  // own already-persisted `port_assignments` column (`getWorktreeSessionById`)
  // plus `dbPathForWorktree` — the exact two pieces `createWorktree`'s own
  // step 6 combines into the same env vars.
  ipcMain.handle(
    IPC_CHANNELS.DEV_SERVER_START,
    (
      _event,
      { projectPath, worktreeSessionId }: { projectPath: string; worktreeSessionId: string }
    ): DevServerStartResult => {
      const projectDb = getProjectDb(projectPath)
      const session = getWorktreeSessionById(projectDb, worktreeSessionId)
      if (!session) throw new Error(`No worktree session: ${worktreeSessionId}`)

      const yamlPath = join(projectPath, 'shopfloor.yaml')
      const { config, errors } = parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
      if (!config || errors.length > 0) {
        throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
      }

      const baseEnv: Record<string, string> = {}
      for (const [name, port] of Object.entries(session.portAssignments)) {
        baseEnv[`SHOPFLOOR_PORT_${name.toUpperCase()}`] = String(port)
      }
      baseEnv[DB_PATH_ENV_VAR] = dbPathForWorktree(session.path)

      const handle = startDevServer({
        db: projectDb,
        worktreeSessionId,
        worktreePath: session.path,
        config,
        baseEnv
      })
      return handle ? { started: true, port: handle.port } : { started: false, port: null }
    }
  )

  // ---- dev-server:stop (QA fix round) ---------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.DEV_SERVER_STOP,
    (
      _event,
      { projectPath, worktreeSessionId }: { projectPath: string; worktreeSessionId: string }
    ): void => {
      stopDevServer(getProjectDb(projectPath), worktreeSessionId)
    }
  )

  // ---- dev-server:has-start-script (QA fix round) ---------------------------
  // Lets the Preview pane disable its Start control up front instead of
  // inviting a click that `startDevServer` itself would just no-op on (no
  // `environment.start` for this platform). Duplicates that one-line check
  // rather than calling `startDevServer` speculatively, since probing by
  // actually starting (then needing to stop) would be a much heavier way to
  // answer the same yes/no question.
  ipcMain.handle(
    IPC_CHANNELS.DEV_SERVER_HAS_START_SCRIPT,
    (_event, { projectPath }: { projectPath: string }): boolean => {
      try {
        const yamlPath = join(projectPath, 'shopfloor.yaml')
        const { config, errors } = parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
        if (!config || errors.length > 0) return false
        const startScript =
          process.platform === 'win32' ? config.environment?.start?.windows : config.environment?.start?.unix
        return Boolean(startScript)
      } catch {
        return false
      }
    }
  )

  // ---- courses:create / copy / update / delete ------------------------------
  ipcMain.handle(IPC_CHANNELS.COURSES_CREATE, (_event, { title }: { title: string }): string => {
    assertNonEmptyString(title, 'title')
    return createCourse(db, title)
  })
  ipcMain.handle(IPC_CHANNELS.COURSES_COPY, (_event, { courseId }: { courseId: string }): string => {
    assertNonEmptyString(courseId, 'courseId')
    return copyCourse(db, stageAuthoringRootDir(), courseId)
  })
  ipcMain.handle(
    IPC_CHANNELS.COURSES_UPDATE,
    (_event, { courseId, details }: { courseId: string; details: { title: string; description: string } }): void => {
      assertNonEmptyString(courseId, 'courseId')
      assertCourseEditable(db, courseId)
      updateCourse(db, courseId, details)
    }
  )
  ipcMain.handle(IPC_CHANNELS.COURSES_DELETE, (_event, { courseId }: { courseId: string }): void => {
    assertNonEmptyString(courseId, 'courseId')
    assertCourseEditable(db, courseId)
    deleteCourse(db, stageAuthoringRootDir(), courseId)
  })

  // ---- courses:export -------------------------------------------------------
  // M6-04: writes a self-contained bundle file for one course and returns
  // its newly-stamped `version_stamp` — courses live in the global DB (`db`
  // here), never a per-project DB, same tier as `library_items`.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_EXPORT,
    (_event, { courseId, filePath }: { courseId: string; filePath: string }): CourseExportResult => {
      assertNonEmptyString(courseId, 'courseId')
      assertNonEmptyString(filePath, 'filePath')
      const versionStamp = exportCourseToFile(db, courseId, filePath)
      return { versionStamp, filePath }
    }
  )

  // ---- courses:import -------------------------------------------------------
  // Reads a bundle file back and reconciles it against any existing course
  // with the same id. See `course-bundle-service.ts`'s `importCourseBundle`
  // for the keep/drop-by-lesson-ID mechanism this returns a summary of.
  // M6-14: uses the `course-player-service.ts` wrapper so the result also
  // reports `isReimport` — the player's version-update modal (grill
  // decisions #28/#36/#38) fires only when this import reconciled against
  // an already-present course, never on a course's first-ever import.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_IMPORT,
    (_event, { filePath }: { filePath: string }): CourseImportResult => {
      assertNonEmptyString(filePath, 'filePath')
      return importCourseFromFileWithNotice(db, stageAuthoringRootDir(), filePath)
    }
  )

  // ---- courses:commands-to-allow / allow-commands ----------------------------
  ipcMain.handle(IPC_CHANNELS.COURSES_COMMANDS_TO_ALLOW, (_event, { courseId }: { courseId: string }): CourseCommand[] => {
    assertNonEmptyString(courseId, 'courseId')
    return listCommandsToAllow(db, courseId)
  })
  ipcMain.handle(
    IPC_CHANNELS.COURSES_ALLOW_COMMANDS,
    (_event, { courseId, commands }: { courseId: string; commands: CourseCommand[] }): void => {
      assertNonEmptyString(courseId, 'courseId')
      allowCommands(db, courseId, commands)
    }
  )

  // ---- courses:get ------------------------------------------------------------
  // The course's own row (no lessons/edges) — the builder shell's
  // tutor-rules/settings tabs need this to know the course's
  // `default_tutor_rules_ref`. `null` if the course doesn't exist.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_GET,
    (_event, { courseId }: { courseId: string }): CourseSummary | null => {
      assertNonEmptyString(courseId, 'courseId')
      return getCourseSummary(db, courseId) ?? null
    }
  )

  // ---- courses:set-default-tutor-rules-ref ---------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.COURSES_SET_DEFAULT_TUTOR_RULES_REF,
    (_event, { courseId, ruleSetId }: { courseId: string; ruleSetId: string }): void => {
      assertNonEmptyString(courseId, 'courseId')
      assertNonEmptyString(ruleSetId, 'ruleSetId')
      assertCourseEditable(db, courseId)
      setCourseDefaultTutorRulesRef(db, courseId, ruleSetId)
    }
  )

  // ---- courses:get-graph ------------------------------------------------------
  // M6-05: the lesson-unlock graph canvas's data source.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_GET_GRAPH,
    (_event, { courseId }: { courseId: string }): LessonGraph => {
      assertNonEmptyString(courseId, 'courseId')
      return getLessonGraph(db, courseId)
    }
  )

  // ---- courses:save-graph -----------------------------------------------------
  // Upsert-only save of the canvas's current nodes/edges — never deletes a
  // lesson missing from `nodes` (see `lesson-graph-service.ts`'s header
  // comment); use `courses:delete-lesson` for that explicit action.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_SAVE_GRAPH,
    (
      _event,
      { courseId, nodes, edges }: { courseId: string; nodes: LessonGraphNode[]; edges: LessonGraphEdge[] }
    ): void => {
      assertNonEmptyString(courseId, 'courseId')
      assertCourseEditable(db, courseId)
      saveLessonGraph(db, courseId, nodes, edges)
    }
  )

  // ---- courses:delete-lesson ---------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.COURSES_DELETE_LESSON,
    (_event, { lessonId }: { lessonId: string }): void => {
      assertNonEmptyString(lessonId, 'lessonId')
      assertLessonEditable(db, lessonId)
      deleteLessonNode(db, lessonId)
    }
  )

  // ---- tutor-rules:get --------------------------------------------------------
  // M6-07: a rule set by its opaque ref id — `null` if it doesn't exist
  // (e.g. a lesson/course with no rules authored yet).
  ipcMain.handle(
    IPC_CHANNELS.TUTOR_RULES_GET,
    (_event, { ruleSetId }: { ruleSetId: string }): TutorRule[] | null => {
      assertNonEmptyString(ruleSetId, 'ruleSetId')
      return getTutorRuleSet(db, ruleSetId) ?? null
    }
  )

  // ---- tutor-rules:save -------------------------------------------------------
  // Full-replace write (grill decision #23 — never layered). The caller
  // (the course/lesson settings panel) is responsible for persisting the
  // returned/given `ruleSetId` back onto `courses.default_tutor_rules_ref`
  // or `lessons.tutor_rules_ref` via `courses:save-graph`/a future
  // course-settings save — this handler only owns the rules content itself.
  ipcMain.handle(
    IPC_CHANNELS.TUTOR_RULES_SAVE,
    (_event, { ruleSetId, rules }: { ruleSetId: string; rules: TutorRuleInput[] }): void => {
      assertNonEmptyString(ruleSetId, 'ruleSetId')
      for (const rule of rules ?? []) {
        assertValidTutorRuleTier(rule.tier)
        assertNonEmptyString(rule.label, 'label')
      }
      assertTutorRulesEditable(db, ruleSetId)
      replaceTutorRuleSet(db, ruleSetId, rules ?? [])
    }
  )

  // ---- tutor-rules:check-file-write ---------------------------------------------
  // The hardcoded, always-on guardrail check — no rule of any tier can ever
  // make this return `allowed: true` for a graded file.
  ipcMain.handle(
    IPC_CHANNELS.TUTOR_RULES_CHECK_FILE_WRITE,
    (_event, { lessonId, filePath }: { lessonId: string; filePath: string }): TutorFileWriteCheckResult => {
      assertNonEmptyString(lessonId, 'lessonId')
      assertNonEmptyString(filePath, 'filePath')
      return checkTutorFileWrite(db, lessonId, filePath)
    }
  )

  // ---- lesson-content:list-blocks ----------------------------------------------
  // M6-06: the lesson-content-block editor's data source (text/code-task/quiz blocks).
  ipcMain.handle(
    IPC_CHANNELS.LESSON_CONTENT_LIST_BLOCKS,
    (_event, { lessonId }: { lessonId: string }): LessonBlock[] => {
      assertNonEmptyString(lessonId, 'lessonId')
      return listLessonBlocks(db, lessonId)
    }
  )

  // ---- lesson-content:save-blocks ------------------------------------------------
  // Full-replace write of a lesson's block list — see
  // `lesson-content-service.ts`'s header comment for why that's safe here.
  ipcMain.handle(
    IPC_CHANNELS.LESSON_CONTENT_SAVE_BLOCKS,
    (_event, { lessonId, blocks }: { lessonId: string; blocks: LessonBlockInput[] }): void => {
      assertNonEmptyString(lessonId, 'lessonId')
      assertLessonEditable(db, lessonId)
      saveLessonBlocks(db, lessonId, blocks ?? [])
    }
  )

  // ---- lesson-content:generate-from-description -----------------------------
  // M6-12: like `pipeline:generate-from-description`, never throws back to
  // the renderer — `generateLessonContentFromDescription` itself catches
  // every failure mode and always resolves with a `{ ok, message }`-shaped
  // result. Nothing is saved here — the renderer feeds the returned
  // `blocks` straight into `LessonContentEditor`'s existing editable state;
  // only an explicit `lesson-content:save-blocks` call persists anything.
  // Model resolution: unlike `pipeline:generate-from-description`, there is
  // no "active project"'s `shopfloor.yaml` to resolve a model from for a
  // global-tier course draft — this falls back directly to the same default
  // model string the pipeline handler uses. Documented judgment call per
  // the M6-12 handoff.
  ipcMain.handle(
    IPC_CHANNELS.LESSON_CONTENT_GENERATE_FROM_DESCRIPTION,
    async (
      _event,
      { description, audience }: { description: string; audience?: string }
    ): Promise<GenerateLessonContentResult> => {
      assertNonEmptyString(description, 'description')
      const model = 'anthropic/claude-sonnet-5-5'
      return generateLessonContentFromDescription(description, audience, model)
    }
  )

  // ---- lesson-content:grade-open-ended ---------------------------------------
  // M6-13: closes the seam Phase 2 left in `gradeOpenEndedAnswer` — grades a
  // learner's open-ended quiz response via `gradeOpenEndedQuizResponse`,
  // which calls `grading-engine.ts`'s `gradeRun` directly (see that
  // function's own comment for why/how). No player UI calls this yet
  // (that's M6-14) — reachable here so this milestone's IPC-level
  // reachability convention is satisfied without waiting on the player.
  // Same never-throws-to-renderer convention as the AI-backed handlers
  // above; no project context exists for quiz content either, so the model
  // fallback is the same documented judgment call as the generator above.
  ipcMain.handle(
    IPC_CHANNELS.LESSON_CONTENT_GRADE_OPEN_ENDED,
    async (
      _event,
      { questionId, learnerResponse, model }: { questionId: string; learnerResponse: string; model?: string }
    ): Promise<GradeOpenEndedQuizResponseResult> => {
      assertNonEmptyString(questionId, 'questionId')
      try {
        const grade = await gradeOpenEndedQuizResponse(
          db,
          questionId,
          learnerResponse ?? '',
          model ?? 'anthropic/claude-sonnet-5-5'
        )
        return { ok: true, grade }
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err)
        return { ok: false, message: `Open-ended grading failed (${detail}).` }
      }
    }
  )

  // ---- lesson-activity:list ----------------------------------------------------
  // M6-08: the lesson-scoped tutor/learner activity feed.
  ipcMain.handle(
    IPC_CHANNELS.LESSON_ACTIVITY_LIST,
    (_event, { lessonId }: { lessonId: string }): LessonActivityEntry[] => {
      assertNonEmptyString(lessonId, 'lessonId')
      return listLessonActivity(db, lessonId)
    }
  )

  // ---- lesson-activity:record-ask -----------------------------------------------
  // The learner ask a tutor action must be anchored to (reactive-only
  // invariant) — recorded as its own feed entry before any tutor action.
  ipcMain.handle(
    IPC_CHANNELS.LESSON_ACTIVITY_RECORD_ASK,
    (_event, { lessonId, text }: { lessonId: string; text: string }): LessonActivityEntry => {
      assertNonEmptyString(lessonId, 'lessonId')
      assertNonEmptyString(text, 'text')
      return recordLearnerAsk(db, lessonId, text)
    }
  )

  // ---- tutor-agent:invoke-file-write ---------------------------------------------
  // M6-08: the tutor's actual sandbox file-write action. Builds the
  // `TutorInvocationContext` from the given learner ask (throws — surfaced
  // to the renderer as a rejected promise — if it's empty), enforcing the
  // reactive-only invariant at this entry point, then delegates to
  // `invokeTutorFileWrite` for the refusal/redirect two-step moment.
  ipcMain.handle(
    IPC_CHANNELS.TUTOR_AGENT_INVOKE_FILE_WRITE,
    (
      _event,
      {
        lessonId,
        learnerAsk,
        sandboxDir,
        courseDefaultRulesRef,
        lessonRulesRef,
        attempt
      }: {
        lessonId: string
        learnerAsk: string
        sandboxDir: string
        courseDefaultRulesRef: string | null
        lessonRulesRef: string | null | undefined
        attempt: { filePath: string; content: string }
      }
    ): TutorActionOutcome => {
      assertNonEmptyString(lessonId, 'lessonId')
      assertNonEmptyString(sandboxDir, 'sandboxDir')
      assertNonEmptyString(attempt?.filePath, 'attempt.filePath')
      const context = buildTutorInvocationContext(db, { learnerAsk, courseDefaultRulesRef, lessonRulesRef })
      return invokeTutorFileWrite(db, context, lessonId, sandboxDir, attempt)
    }
  )

  // ---- code-task:list-stages -----------------------------------------------------
  // M6-09: the authoring editor's stage/hint data source.
  ipcMain.handle(
    IPC_CHANNELS.CODE_TASK_LIST_STAGES,
    (_event, { lessonId }: { lessonId: string }): CodeTaskStageSummary[] => {
      assertNonEmptyString(lessonId, 'lessonId')
      return listStages(db, lessonId)
    }
  )

  // ---- code-task:save-stages -----------------------------------------------------
  // Upsert-by-id save of a lesson's whole stage list — see
  // `code-task-authoring-service.ts`'s header comment for why this is
  // upsert, not the full-replace `lesson-content:save-blocks` uses.
  ipcMain.handle(
    IPC_CHANNELS.CODE_TASK_SAVE_STAGES,
    (
      _event,
      { lessonId, stages }: { lessonId: string; stages: CodeTaskStageInput[] }
    ): CodeTaskStageSummary[] => {
      assertNonEmptyString(lessonId, 'lessonId')
      assertLessonEditable(db, lessonId)
      return saveStages(db, lessonId, stageAuthoringRootDir(), stages ?? [])
    }
  )

  // ---- code-task:dry-run-stage ----------------------------------------------------
  // M6-09's mandatory pre-publish dry run — real worktree execution against
  // the author's own starting files (the same real-execution model M6-10
  // builds for the learner's explicit submit).
  ipcMain.handle(
    IPC_CHANNELS.CODE_TASK_DRY_RUN_STAGE,
    async (_event, { stageId }: { stageId: string }): Promise<CodeTaskCheckRunResult> => {
      assertNonEmptyString(stageId, 'stageId')
      return gradeStage(db, stageId, {
        mode: 'dry-run',
        realProject: getRealProjectForEnrollment(db, getCourseOfStage(db, stageId)) ?? undefined,
        sandboxRootDir: courseSandboxRootDir(),
        getProjectDb
      })
    }
  )

  // ---- code-task:submit-stage ------------------------------------------------------
  // M6-10: the learner's explicit "Check my work" submit — never automatic.
  // M6-14 closes the gap Phase 3 flagged: for a 'real-project' course,
  // `getRealProjectForEnrollment` resolves the learner's own already-
  // registered project (linked once via `courses:set-real-project`'s
  // one-time picker) and passes it through as `gradeStage`'s `realProject`.
  // Sandbox-mode courses pass `undefined`, which `gradeStage` never reads
  // for that mode.
  ipcMain.handle(
    IPC_CHANNELS.CODE_TASK_SUBMIT_STAGE,
    async (
      _event,
      { stageId, learnerFiles }: { stageId: string; learnerFiles?: { path: string; content: string }[] }
    ): Promise<CodeTaskCheckRunResult> => {
      assertNonEmptyString(stageId, 'stageId')
      const courseId = getCourseOfStage(db, stageId)
      const enrollmentId = ensureEnrollment(db, courseId)
      const realProject = getRealProjectForEnrollment(db, courseId) ?? undefined
      return gradeStage(db, stageId, {
        mode: 'submit',
        enrollmentId,
        realProject,
        learnerFiles,
        sandboxRootDir: courseSandboxRootDir(),
        getProjectDb
      })
    }
  )

  // ---- code-task:get-files / save-files -------------------------------------
  ipcMain.handle(IPC_CHANNELS.CODE_TASK_GET_FILES, (_event, { stageId }: { stageId: string }): CodeTaskFiles => {
    assertNonEmptyString(stageId, 'stageId')
    return getStageFiles(db, stageId)
  })
  ipcMain.handle(
    IPC_CHANNELS.CODE_TASK_SAVE_FILES,
    (_event, { stageId, files }: { stageId: string; files: CodeTaskFiles }): void => {
      assertNonEmptyString(stageId, 'stageId')
      assertStageEditable(db, stageId)
      saveStageFiles(db, stageAuthoringRootDir(), stageId, files)
    }
  )

  // ---- courses:set-sandbox-mode ----------------------------------------------------
  // M6-11: the course settings panel's sandbox-vs-real-project choice.
  // Actually determines which environment M6-10's `gradeStage` uses — read
  // directly from `courses.sandbox_mode` by `getCourseForLesson`, not just
  // persisted inertly.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_SET_SANDBOX_MODE,
    (_event, { courseId, sandboxMode }: { courseId: string; sandboxMode: CourseSandboxMode }): void => {
      assertNonEmptyString(courseId, 'courseId')
      if (sandboxMode !== 'sandbox' && sandboxMode !== 'real-project') {
        throw new Error(`Invalid sandboxMode: ${String(sandboxMode)}`)
      }
      assertCourseEditable(db, courseId)
      setCourseSandboxMode(db, courseId, sandboxMode)
    }
  )

  // ---- courses:get-track-definitions ------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.COURSES_GET_TRACK_DEFINITIONS,
    (_event, { courseId }: { courseId: string }): CourseTrackDefinition[] => {
      assertNonEmptyString(courseId, 'courseId')
      return getTrackDefinitions(db, courseId)
    }
  )

  // ---- courses:save-track-definitions ------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.COURSES_SAVE_TRACK_DEFINITIONS,
    (
      _event,
      { courseId, tracks }: { courseId: string; tracks: CourseTrackDefinition[] }
    ): void => {
      assertNonEmptyString(courseId, 'courseId')
      assertCourseEditable(db, courseId)
      saveTrackDefinitions(db, courseId, tracks ?? [])
    }
  )

  // ---- courses:list ------------------------------------------------------------
  // M6-14: `/learn`'s course list, with per-course lesson progress (never
  // XP, grill decision #7) and the set-vs-imported `source` the list page
  // uses to visually distinguish cards.
  ipcMain.handle(IPC_CHANNELS.COURSES_LIST, (): LearnerCourseSummary[] => {
    return listCoursesForLearner(db)
  })

  // ---- courses:get-sidebar -------------------------------------------------------
  // M6-14: the player's flattened sidebar — see `course-player-service.ts`'s
  // header comment for the full algorithm.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_GET_SIDEBAR,
    (_event, { courseId }: { courseId: string }): PlayerSidebar => {
      assertNonEmptyString(courseId, 'courseId')
      return getPlayerSidebar(db, courseId)
    }
  )

  // ---- courses:choose-track -------------------------------------------------------
  // The explicit track-choice moment (grill decision #21) — never silently auto-assigned.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_CHOOSE_TRACK,
    (_event, { courseId, trackName }: { courseId: string; trackName: string }): void => {
      assertNonEmptyString(courseId, 'courseId')
      assertNonEmptyString(trackName, 'trackName')
      chooseTrack(db, courseId, trackName)
    }
  )

  // ---- courses:complete-lesson -------------------------------------------------------
  // For 'view'/'quiz' completion-kind lessons (a code-task lesson completes
  // automatically once its last stage's `code-task:submit-stage` passes —
  // the player calls this explicitly only for the non-code-task cases).
  ipcMain.handle(
    IPC_CHANNELS.COURSES_COMPLETE_LESSON,
    (_event, { courseId, lessonId }: { courseId: string; lessonId: string }): void => {
      assertNonEmptyString(courseId, 'courseId')
      assertNonEmptyString(lessonId, 'lessonId')
      markLessonComplete(db, courseId, lessonId)
    }
  )

  // ---- courses:get-enrollment -------------------------------------------------------
  // The player's read of its own enrollment state (current track,
  // real-project link, last-seen version stamp) — e.g. to decide whether to
  // show the one-time real-project picker.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_GET_ENROLLMENT,
    (_event, { courseId }: { courseId: string }): EnrollmentState => {
      assertNonEmptyString(courseId, 'courseId')
      return getEnrollmentState(db, courseId)
    }
  )

  // ---- courses:set-real-project -------------------------------------------------------
  // M6-14: closes the real-project↔course link gap M6-10 flagged — the
  // one-time "choose your project" picker (reusing `projects:list`, the
  // same registered-project list every other picker in the app already
  // uses) writes the learner's choice here.
  ipcMain.handle(
    IPC_CHANNELS.COURSES_SET_REAL_PROJECT,
    (_event, { courseId, projectId }: { courseId: string; projectId: string }): void => {
      assertNonEmptyString(courseId, 'courseId')
      assertNonEmptyString(projectId, 'projectId')
      setRealProjectForEnrollment(db, courseId, projectId)
    }
  )
}

/** The model of a project's pipeline, or else of the first one that has any. */
function modelOf(projectPath: string, pipelineName: string | null | undefined): string | null {
  const { config } = parseShopfloorYaml(readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8'))
  if (config == null) return null
  const own = pipelineName != null ? [config.pipelines[pipelineName]] : []
  const steps = [...own, ...Object.values(config.pipelines)].flatMap((pipeline) => pipeline?.steps ?? [])
  return steps.find((step): step is InvokeModelStep => step.type === 'invoke-model' && step.model !== '')?.model ?? null
}

/** Where sandbox-mode disposable course projects live on disk. */
function courseSandboxRootDir(): string {
  return join(app.getPath('userData'), 'course-sandboxes')
}

/** Where a code task's authoring-time starting/check file directories live on disk. */
function stageAuthoringRootDir(): string {
  return join(app.getPath('userData'), 'course-authoring', 'code-task-stages')
}

// ---------------------------------------------------------------------------
// Convenience: initialise with the app's default database path
// ---------------------------------------------------------------------------

export function initHandlers(): {
  automaticStarts: AutomaticStarts
  globalDb: Database.Database
  getProjectDb: (projectPath: string) => Database.Database
} {
  // Global registry DB — holds the projects list and app-level settings.
  const dbPath = join(app.getPath('userData'), 'shopfloor.db')
  const db = getDatabase(dbPath, 'global')
  // M6-15: seeds Shopfloor's own starter courses once, idempotently, on
  // every app start — the natural first-run hook, since there is no
  // separate app-bootstrap module and this is the one place the global DB
  // is opened for the real app (as opposed to a test's own `getDatabase`
  // call). Safe to call every launch — `seedStarterCourses` no-ops once the
  // primary starter course id already exists. Wrapped defensively: a
  // seeding failure (e.g. disk issue writing stage directories) must never
  // prevent the rest of the app's real IPC handlers from registering.
  try {
    seedStarterCourses(db, stageAuthoringRootDir())
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Failed to seed starter courses:', err)
  }
  // Per-project data (tasks, runs, worktree_sessions, agent_messages) lives in
  // <projectDir>/.shopfloor/state.db, opened on demand by getOrOpenProjectDb.
  const automaticStarts = new AutomaticStarts({
    globalDb: db,
    getProjectDb: getOrOpenProjectDb,
    getWindow: () => BrowserWindow.getAllWindows()[0]
  })
  registerHandlers(db, getOrOpenProjectDb, automaticStarts)
  return { automaticStarts, globalDb: db, getProjectDb: getOrOpenProjectDb }
}

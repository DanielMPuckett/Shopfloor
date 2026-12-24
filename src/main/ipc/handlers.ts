import { ipcMain, app, dialog, BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync, readFileSync } from 'fs'
import { join, basename } from 'path'
import Database from 'better-sqlite3'
import { IPC_CHANNELS, type Project, type Task, type TaskImage, type Run, type WorktreeSession, type Quest, type MasteryChallenge, type StoredRecommendation, type DimensionGrade, type LatestGradeResult, type ImprovementNotification, type DimensionGradeHistory, type UpdateCheckResult } from '@shared/ipc-types'
import { checkForUpdate, downloadUpdate, quitAndInstall } from '../updater'
import { readStepOutputImageAsDataUrl } from '../game/step-output-images'
import type { PipelineAST } from '@shared/pipeline-types'
import { getDatabase } from '../db/database'
import { parseShopfloorYaml } from '../yaml/parser'
import { getAstService } from '../yaml/ast-service'
import { providerRegistry } from '../providers/registry'
import { OllamaProvider } from '../providers/ollama'
import { saveCredential, loadCredential, clearCredential } from '../providers/keychain'
import {
  startDeviceFlow as githubStartDeviceFlow,
  pollDeviceFlow as githubPollDeviceFlow,
  isGithubConnected,
  clearGithubToken,
  listOpenIssues
} from '../integrations/github'
import { detectLanguages } from '../game/tech-debt/language-detector'
import {
  resolveTooling,
  saveToolingConfig,
  loadToolingConfig,
  type ToolingConfig
} from '../game/tech-debt/tooling-resolver'
import { listActiveSessions, cleanupOrphanedSessions } from '../worktree/manager'
import { saveTaskImages, getTaskImages } from '../tasks/task-images'
import {
  buildTranscript,
  gradeRun,
  saveGradeResults,
  getGradesForRun,
  getMostRecentGradedRunId,
  getGradeHistory
} from '../game/grading-engine'
import { resolveGate, submitRun } from '../pipeline/runner'
import { listNotifications, dismissNotification } from '../game/notifications'
import { getWaveSteps, getWaveSummary } from '../game/wave-service'
import {
  createQuest,
  listQuestsForProject,
  getQuestById,
  updateQuestStatus,
  updateQuestFields,
  deleteQuest,
  linkRunToQuest,
  unlinkRunFromQuest,
  type QuestStatus
} from '../game/quest-service'
import { getActiveBosses, type Boss } from '../game/boss-fight-service'
import {
  getChallengeForRun,
  dismissChallenge,
  listChallenges,
  submitSolution,
  getTotalXp
} from '../game/critic-agent'
import {
  listRecommendations,
  dismissRecommendation
} from '../game/recommendation-engine'

// ---------------------------------------------------------------------------
// Per-project database management
// ---------------------------------------------------------------------------

/** Cache of open per-project databases, keyed by projectPath. */
const projectDbCache = new Map<string, Database.Database>()

/** In-memory index from taskId → projectPath, populated on task creation. */
const taskProjectIndex = new Map<string, string>()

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

interface TaskRow {
  id: string
  project_id: string
  title: string
  description: string | null
  status: string
  created_at: number
  updated_at: number
  source_issue_number: number | null
  source_issue_url: string | null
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

function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description ?? '',
    status: row.status as Task['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sourceIssueNumber: row.source_issue_number,
    sourceIssueUrl: row.source_issue_url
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
    error: row.error
  }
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
  getProjectDb: (projectPath: string) => Database.Database = () => db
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

    // Ensure the project row also exists in the per-project DB (satisfies FKs
    // for tasks/runs that reference projects(id) within the same DB file).
    const projectDb = getProjectDb(projectPath)
    const existsInProjectDb = projectDb
      .prepare('SELECT id FROM projects WHERE path = ?')
      .get(projectPath)
    if (!existsInProjectDb) {
      projectDb.prepare(
        'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(project.id, project.name, projectPath, project.createdAt, project.updatedAt)
    }

    return project
  })

  // ---- projects:list ------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROJECTS_LIST, (): Project[] => {
    const rows = db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all() as ProjectRow[]
    return rows.map(rowToProject)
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
      const now = Date.now()
      const id = crypto.randomUUID()

      projectDb.prepare(
        `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at, source_issue_number, source_issue_url)
         VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`
      ).run(
        id,
        projectId,
        input.title,
        input.description,
        now,
        now,
        input.sourceIssueNumber ?? null,
        input.sourceIssueUrl ?? null
      )

      if (input.images != null && input.images.length > 0) {
        saveTaskImages(projectDb, projectRow.path, id, input.images)
      }

      taskProjectIndex.set(id, projectRow.path)

      return rowToTask(projectDb.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow)
    }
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
    const rows = projectDb
      .prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at DESC')
      .all(projectId) as TaskRow[]
    return rows.map(rowToTask)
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

  // ---- dialog:open-project ------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.DIALOG_OPEN_PROJECT, async (): Promise<Project | null> => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (result.canceled || result.filePaths.length === 0) return null

    const projectPath = result.filePaths[0]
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

    // Open (or warm up) the per-project database.
    const projectDb = getProjectDb(projectPath)
    const existsInProjectDb = projectDb
      .prepare('SELECT id FROM projects WHERE path = ?')
      .get(projectPath)
    if (!existsInProjectDb) {
      projectDb.prepare(
        'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      ).run(project.id, project.name, projectPath, project.createdAt, project.updatedAt)
    }

    return project
  })

  // ---- project:create-shopfloor-yaml --------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.PROJECT_CREATE_YAML,
    (
      _event,
      projectPath: string,
      config: { name: string; maxWorktrees: number; outputMode: 'pr' | 'branch' | 'local' }
    ): void => {
      const yaml = `version: 1

project:
  name: ${config.name}
  max_worktrees: ${config.maxWorktrees}
  output:
    mode: ${config.outputMode}

pipelines:
  default:
    steps: []

gates:
  after_spec: true
  before_merge: true

environment:
  ports: []
  setup: {}
  teardown: {}

improvement_loop:
  dimensions: []
  triggers:
    manual: true

integrations:
  github:
    repo: null
  linear:
    team_id: null
`
      writeFileSync(join(projectPath, 'shopfloor.yaml'), yaml, 'utf8')
    }
  )

  // ---- yaml:parse ---------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.YAML_PARSE, (_event, content: string) =>
    parseShopfloorYaml(content)
  )

  // ---- providers:ping -----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_PING, async (_event, { name }: { name: string }): Promise<boolean> => {
    const provider = providerRegistry.get(name)
    if (!provider || provider.ping == null) return false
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
      if (!provider || provider.testConnection == null) return false
      return provider.testConnection()
    }
  )

  // ---- providers:list-models ----------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_LIST_MODELS, async (_event, { provider: providerName }: { provider: string }): Promise<string[]> => {
    const provider = providerRegistry.get(providerName)
    if (!provider) throw new Error(`Unknown provider: ${providerName}`)
    // listModels() is a utility method on OllamaProvider, not part of the Provider interface
    if (provider instanceof OllamaProvider) return provider.listModels()
    throw new Error(`Provider "${providerName}" does not support listing models`)
  })

  // ---- providers:ping-all -------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_PING_ALL, async (): Promise<import('@shared/ipc-types').ProviderStatus[]> => {
    return providerRegistry.pingAll()
  })

  // ---- providers:save-key -------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_SAVE_KEY, (_event, { key, value }: { key: string; value: string }): void => {
    saveCredential(key, value)
  })

  // ---- providers:has-key --------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_HAS_KEY, (_event, { key }: { key: string }): boolean => {
    return loadCredential(key) !== null
  })

  // ---- providers:clear-key ------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_CLEAR_KEY, (_event, { key }: { key: string }): void => {
    clearCredential(key)
  })

  // ---- providers:get-config -----------------------------------------------
  // Returns non-secret config (e.g. Ollama base URL) from ~/.shopfloor/config.yaml
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_GET_CONFIG, (_event, { name }: { name: string }): import('@shared/ipc-types').ProviderConfig => {
    if (name === 'ollama') {
      const provider = providerRegistry.get('ollama')
      if (provider instanceof OllamaProvider) return { baseUrl: provider.baseUrl }
    }
    return {}
  })

  // ---- providers:save-config ----------------------------------------------
  // Persists non-secret config to ~/.shopfloor/config.yaml
  ipcMain.handle(IPC_CHANNELS.PROVIDERS_SAVE_CONFIG, async (_event, { name, config }: { name: string; config: import('@shared/ipc-types').ProviderConfig }): Promise<void> => {
    if (name === 'ollama' && config.baseUrl != null) {
      const { join } = await import('path')
      const { homedir } = await import('os')
      const { readFileSync, writeFileSync, mkdirSync } = await import('fs')
      const { stringify } = await import('yaml')
      const cfgDir = join(homedir(), '.shopfloor')
      mkdirSync(cfgDir, { recursive: true })
      const cfgPath = join(cfgDir, 'config.yaml')
      let existing: Record<string, unknown> = {}
      try { existing = JSON.parse(readFileSync(cfgPath, 'utf8')) as Record<string, unknown> } catch { /* new file */ }
      const updated = { ...existing, providers: { ...(existing['providers'] as object ?? {}), ollama: { base_url: config.baseUrl } } }
      writeFileSync(cfgPath, stringify(updated), 'utf8')
    }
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

  // ---- runs:submit --------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RUNS_SUBMIT,
    async (_event, taskId: string, pipelineName: string): Promise<{ runId: string }> => {
      // Look up which project owns this task
      const projectPath = taskProjectIndex.get(taskId)
      if (!projectPath) throw new Error(`Task not found: ${taskId}`)

      const projectDb = getProjectDb(projectPath)

      // Look up task from per-project DB
      const taskRow = projectDb
        .prepare('SELECT * FROM tasks WHERE id = ?')
        .get(taskId) as TaskRow | undefined
      if (!taskRow) throw new Error(`Task not found: ${taskId}`)

      // Look up project from registry
      const projectRow = db
        .prepare('SELECT * FROM projects WHERE id = ?')
        .get(taskRow.project_id) as ProjectRow | undefined
      if (!projectRow) throw new Error(`Project not found: ${taskRow.project_id}`)

      // Parse shopfloor.yaml
      const yamlPath = join(projectRow.path, 'shopfloor.yaml')
      const yamlContent = readFileSync(yamlPath, 'utf8')
      const { config, errors } = parseShopfloorYaml(yamlContent)
      if (!config || errors.length > 0) {
        throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
      }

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
        pipelineName: pipelineName ?? 'default'
      })
    }
  )

  // ---- pipeline:load -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.PIPELINE_LOAD,
    (_event, { projectPath }: { projectPath: string }): PipelineAST => {
      const win = BrowserWindow.getAllWindows()[0]
      const svc = getAstService(projectPath, (event, payload) => {
        if (win != null) {
          const channel =
            event === 'updated' ? IPC_CHANNELS.PIPELINE_UPDATED : IPC_CHANNELS.PIPELINE_CONFLICT
          win.webContents.send(channel, payload)
        }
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

  // ---- waves:get-steps ----------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.WAVES_GET_STEPS, async (_event, { runId, projectPath }: { runId: string; projectPath: string }) => {
    return getWaveSteps(getProjectDb(projectPath), runId)
  })

  // ---- waves:get-summary --------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.WAVES_GET_SUMMARY, async (_event, { runId, projectPath, projectId, pipelineName }: { runId: string; projectPath: string; projectId: string; pipelineName: string }) => {
    return getWaveSummary(getProjectDb(projectPath), runId, projectId, pipelineName)
  })

  // ---- quests:create -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.QUESTS_CREATE,
    async (
      _event,
      { projectPath, projectId, input }: { projectPath: string; projectId: string; input: Omit<Quest, 'id' | 'createdAt' | 'completedAt' | 'status'> }
    ): Promise<Quest> => {
      return createQuest(getProjectDb(projectPath), { ...input, projectId })
    }
  )

  // ---- quests:list ---------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.QUESTS_LIST,
    async (_event, { projectPath, projectId }: { projectPath: string; projectId: string }): Promise<Quest[]> => {
      return listQuestsForProject(getProjectDb(projectPath), projectId)
    }
  )

  // ---- quests:update -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.QUESTS_UPDATE,
    async (
      _event,
      {
        projectPath,
        questId,
        fields
      }: {
        projectPath: string
        questId: string
        fields: { status?: QuestStatus; title?: string; description?: string; source?: string; criteria?: string; xpReward?: number }
      }
    ): Promise<Quest> => {
      const projectDb = getProjectDb(projectPath)
      const { status, ...restFields } = fields
      if (status !== undefined) {
        updateQuestStatus(projectDb, questId, status)
      }
      if (Object.keys(restFields).length > 0) {
        updateQuestFields(projectDb, questId, restFields)
      }
      return getQuestById(projectDb, questId)!
    }
  )

  // ---- quests:delete -------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.QUESTS_DELETE,
    async (_event, { projectPath, questId }: { projectPath: string; questId: string }): Promise<void> => {
      deleteQuest(getProjectDb(projectPath), questId)
    }
  )

  // ---- quests:link-run -----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.QUESTS_LINK_RUN,
    async (
      _event,
      { projectPath, questId, runId }: { projectPath: string; questId: string; runId: string }
    ): Promise<void> => {
      linkRunToQuest(getProjectDb(projectPath), questId, runId)
    }
  )

  // ---- quests:unlink-run ---------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.QUESTS_UNLINK_RUN,
    async (
      _event,
      { projectPath, questId, runId }: { projectPath: string; questId: string; runId: string }
    ): Promise<void> => {
      unlinkRunFromQuest(getProjectDb(projectPath), questId, runId)
    }
  )

  // ---- bosses:list -----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.BOSSES_LIST,
    async (_event, { projectPath }: { projectPath: string }): Promise<Boss[]> => {
      return getActiveBosses(getProjectDb(projectPath))
    }
  )

  // ---- mastery:get-challenge -----------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.MASTERY_GET_CHALLENGE,
    (_event, { runId }: { runId: string }): MasteryChallenge | null =>
      getChallengeForRun(db, runId)
  )

  // ---- mastery:list --------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.MASTERY_LIST,
    (): MasteryChallenge[] => listChallenges(db)
  )

  // ---- mastery:submit-solution --------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.MASTERY_SUBMIT_SOLUTION,
    (
      _event,
      { challengeId, userCode }: { challengeId: string; userCode: string }
    ): { passed: boolean; feedback: string } => submitSolution(db, challengeId, userCode)
  )

  // ---- mastery:dismiss -----------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.MASTERY_DISMISS,
    (_event, { challengeId }: { challengeId: string }): void => {
      dismissChallenge(db, challengeId)
    }
  )

  // ---- mastery:get-xp ------------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.MASTERY_GET_XP,
    (): number => getTotalXp(db)
  )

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

      const yamlPath = join(projectPath, 'shopfloor.yaml')
      const { config, errors } = parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
      if (!config || errors.length > 0) {
        throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
      }

      const dimensions = config.improvement_loop.dimensions.map((d) => d.name)
      const model = config.pipelines.default.steps.find((s) => s.type === 'invoke-model') as
        | { model?: string }
        | undefined
      if (model?.model == null) throw new Error('No invoke-model step found to grade with')

      const runRow = projectDb.prepare('SELECT id FROM runs ORDER BY rowid DESC LIMIT 1').get() as
        | { id: string }
        | undefined
      if (!runRow) return []

      const transcript = buildTranscript(projectDb, runRow.id)
      const grades = await gradeRun(transcript, dimensions, model.model)
      saveGradeResults(projectDb, runRow.id, grades)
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

      return config.improvement_loop.dimensions.map((d) => ({
        dimension: d.name,
        points: getGradeHistory(projectDb, d.name)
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
  ipcMain.handle(IPC_CHANNELS.GITHUB_STATUS, (): import('@shared/ipc-types').GithubStatus => {
    return { connected: isGithubConnected() }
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

  // ---- github:list-issues ---------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.GITHUB_LIST_ISSUES,
    async (
      _event,
      { projectPath }: { projectPath: string }
    ): Promise<import('@shared/ipc-types').GithubIssueSummary[]> => {
      const yamlPath = join(projectPath, 'shopfloor.yaml')
      const { config, errors } = parseShopfloorYaml(readFileSync(yamlPath, 'utf8'))
      if (!config || errors.length > 0) {
        throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)
      }

      const repo = config.integrations?.github?.repo
      if (repo == null) {
        throw new Error('No GitHub repo configured in shopfloor.yaml (integrations.github.repo)')
      }

      return listOpenIssues(repo)
    }
  )

  // ---- run:resolve-gate -------------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RUN_RESOLVE_GATE,
    (_event, payload: import('@shared/ipc-types').GateDecisionPayload): boolean => {
      return resolveGate(payload.runId, payload.stepName, payload.decision)
    }
  )

  // ---- tech-debt:get-tooling ------------------------------------------------
  // Returns the saved per-project tooling config, or detects + resolves (and
  // persists) a default on first access for that project.
  ipcMain.handle(
    IPC_CHANNELS.TECH_DEBT_GET_TOOLING,
    (_event, { projectPath }: { projectPath: string }): ToolingConfig => {
      const projectDb = getProjectDb(projectPath)
      const existing = loadToolingConfig(projectDb)
      if (existing != null) return existing

      const languages = detectLanguages(projectPath)
      const resolved = resolveTooling(languages)
      saveToolingConfig(projectDb, resolved)
      return resolved
    }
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

  // ---- app:get-version ------------------------------------------------------
  ipcMain.handle(IPC_CHANNELS.APP_GET_VERSION, (): string => {
    return app.getVersion()
  })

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

  // ---- run:get-message-image --------------------------------------------
  ipcMain.handle(
    IPC_CHANNELS.RUN_GET_MESSAGE_IMAGE,
    (_event, { filePath }: { filePath: string }): string => {
      return readStepOutputImageAsDataUrl(filePath)
    }
  )
}

// ---------------------------------------------------------------------------
// Convenience: initialise with the app's default database path
// ---------------------------------------------------------------------------

export function initHandlers(): void {
  // Global registry DB — holds the projects list and app-level settings.
  const dbPath = join(app.getPath('userData'), 'shopfloor.db')
  const db = getDatabase(dbPath, 'global')
  // Per-project data (tasks, runs, worktree_sessions, agent_messages) lives in
  // <projectDir>/.shopfloor/state.db, opened on demand by getOrOpenProjectDb.
  registerHandlers(db, getOrOpenProjectDb)
}

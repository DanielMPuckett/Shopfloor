import { ipcMain, app, dialog, BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync, readFileSync } from 'fs'
import { join, basename } from 'path'
import Database from 'better-sqlite3'
import { IPC_CHANNELS, type Project, type Task, type Run, type WorktreeSession, type Quest, type MasteryChallenge, type StoredRecommendation } from '@shared/ipc-types'
import type { PipelineAST } from '@shared/pipeline-types'
import { getDatabase } from '../db/database'
import { parseShopfloorYaml } from '../yaml/parser'
import { getAstService } from '../yaml/ast-service'
import { providerRegistry } from '../providers/registry'
import { OllamaProvider } from '../providers/ollama'
import { saveCredential, loadCredential, clearCredential } from '../providers/keychain'
import { listActiveSessions, cleanupOrphanedSessions } from '../worktree/manager'
import { executePipeline } from '../pipeline/runner'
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
      input: { title: string; description: string }
    ): Task => {
      const projectRow = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as ProjectRow | undefined
      if (!projectRow) throw new Error(`Project not found: ${projectId}`)

      const projectDb = getProjectDb(projectRow.path)
      const now = Date.now()
      const id = crypto.randomUUID()

      projectDb.prepare(
        `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`
      ).run(id, projectId, input.title, input.description, now, now)

      taskProjectIndex.set(id, projectRow.path)

      return rowToTask(projectDb.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow)
    }
  )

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
    if (!provider) return false
    // ping() is a utility method on OllamaProvider, not part of the Provider interface
    if (provider instanceof OllamaProvider) return provider.ping()
    return false
  })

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

      // Create run row in per-project DB
      const runId = crypto.randomUUID()
      projectDb.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')").run(
        runId,
        taskId
      )

      // Fire and forget — IPC returns immediately with the runId
      const win = BrowserWindow.getAllWindows()[0]
      if (win != null) {
        void executePipeline({
          db: projectDb,
          globalDb: db,
          win,
          projectId: projectRow.id,
          projectPath: projectRow.path,
          taskId,
          runId,
          config,
          pipelineName: pipelineName ?? 'default'
        })
      }

      return { runId }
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

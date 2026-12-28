import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import type { ShopfloorConfig } from '../../shared/pipeline-types'
import { ensureGraph } from '../../shared/pipeline-graph'
import { parseShopfloorYaml } from '../yaml/parser'
import { restoreQueuedRun, startQueuedRunsUpToLimit } from './runner'
import {
  failInterruptedRuns,
  failQueuedRun,
  getQueuedRunsForProject,
  type QueuedRun,
  type StoredLaunchParams
} from './run-concurrency-service'

// ---------------------------------------------------------------------------
// Recovers each project's runs after an app restart. A run's execution lives
// only in the main process, so whatever the last session left 'pending' or
// 'running' is dead but would still occupy a run slot, and whatever it left
// 'queued' has nobody to start it.
// ---------------------------------------------------------------------------

export interface RecoverRunsParams {
  globalDb: Database.Database
  getProjectDb: (projectPath: string) => Database.Database
  win: BrowserWindow
}

interface RegisteredProject {
  id: string
  path: string
}

let recovered = false

/**
 * Call once at startup, before any run can be submitted. Synchronous up to
 * and including starting the queued runs (which then execute in the
 * background), so it can never mistake a run of this session for a stale one.
 * Never throws; a repeated call does nothing.
 */
export function recoverRunsAfterRestart(params: RecoverRunsParams): void {
  if (recovered) return
  recovered = true

  let projects: RegisteredProject[]
  try {
    projects = params.globalDb.prepare('SELECT id, path FROM projects').all() as RegisteredProject[]
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[shopfloor] could not list projects to recover their runs:', err)
    return
  }

  for (const project of projects) {
    try {
      recoverProject(project, params)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`[shopfloor] could not recover runs for ${project.path}:`, err)
    }
  }
}

function recoverProject(project: RegisteredProject, { globalDb, getProjectDb, win }: RecoverRunsParams): void {
  // Opening the database would create it, and with it the folder of a project
  // that has been moved or deleted.
  if (!existsSync(join(project.path, '.shopfloor', 'state.db'))) return

  const db = getProjectDb(project.path)
  failInterruptedRuns(db, project.id)

  const queued = getQueuedRunsForProject(db, project.id)
  if (queued.length === 0) return

  for (const run of queued) {
    const launch = resolveLaunch(run, loadConfig(project.path, run.pipelineName ?? undefined))
    if ('error' in launch) {
      failQueuedRun(db, run.runId, launch.error)
      continue
    }
    restoreQueuedRun(run.runId, {
      db,
      globalDb,
      win,
      projectId: project.id,
      projectPath: project.path,
      taskId: run.taskId,
      ...launch
    })
  }

  startQueuedRunsUpToLimit(db, project.id)
}

type Launch = { config: ShopfloorConfig; pipelineName: string } & StoredLaunchParams

/** Works out how to start a queued run again, or why it can't be. */
function resolveLaunch(run: QueuedRun, config: ShopfloorConfig | { error: string }): Launch | { error: string } {
  if (run.isEvaluation) {
    return { error: 'Shopfloor closed before this evaluation run started. Run the evaluation again to compare models.' }
  }

  const stored = parseLaunchParams(run.launchParamsJson)
  if (run.pipelineName == null || stored == null) {
    return {
      error:
        'This run was queued before Shopfloor closed, and its original settings were not saved, so it could not be restarted. Submit the task again.'
    }
  }

  if ('error' in config) return { error: `Queued run could not be restarted: ${config.error}` }

  const { pipelineName } = run
  if (!Object.hasOwn(config.pipelines, pipelineName)) {
    return {
      error: `Queued run could not be restarted: pipeline "${pipelineName}" is no longer in shopfloor.yaml.`
    }
  }
  const { entryPointId } = stored
  if (
    entryPointId != null &&
    !ensureGraph(config.pipelines[pipelineName]).entryPoints.some((e) => e.id === entryPointId)
  ) {
    return {
      error: `Queued run could not be restarted: entry point "${entryPointId}" is no longer in pipeline "${pipelineName}".`
    }
  }

  return { config, pipelineName, ...stored }
}

function parseLaunchParams(json: string | null): StoredLaunchParams | null {
  if (json == null) return null
  try {
    const value: unknown = JSON.parse(json)
    return value != null && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

function loadConfig(projectPath: string, pipelineName?: string): ShopfloorConfig | { error: string } {
  let yaml: string
  try {
    yaml = readFileSync(join(projectPath, 'shopfloor.yaml'), 'utf8')
  } catch (err) {
    return { error: `shopfloor.yaml could not be read (${err instanceof Error ? err.message : String(err)}).` }
  }
  const { config, errors } = parseShopfloorYaml(yaml, pipelineName)
  if (config == null || errors.length > 0) {
    return { error: `shopfloor.yaml is invalid (${errors[0]?.message ?? 'parse failed'}).` }
  }
  return config
}

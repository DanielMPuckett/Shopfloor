import { existsSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import { parse } from 'yaml'
import type { EntryPoint } from '../../shared/pipeline-types'
import type { AutomaticStart } from '../../shared/ipc-types'
import { decodeEntryPoint } from '../../shared/pipeline-graph'
import { describeStart, isAutomatic } from '../../shared/automatic-start'
import { startsBetween } from '../../shared/schedule'
import { ensureProjectRow } from '../db/project-row'
import { noteMoves } from '../tasks/task-moves'
import { flushAstServices } from '../yaml/ast-service'
import { parseShopfloorYaml } from '../yaml/parser'
import { submitRun } from './runner'
import { StartEvents, type EventStart } from './start-events'

// ---------------------------------------------------------------------------
// Starts pipelines without a person, at the times and events in shopfloor.yaml.
//
// The file says when; the project's database says whether, on this computer.
// A start runs commands, so one that came with someone else's project stays
// off until a person turns it on here.
// ---------------------------------------------------------------------------

/** A start this late was held up by something, such as a sleeping computer, so the person decides. */
const ON_TIME_MS = 2 * 60_000
const CHECK_EVERY_MS = 5_000

interface Project {
  id: string
  name: string
  path: string
}

export interface AutomaticStartsParams {
  globalDb: Database.Database
  getProjectDb: (projectPath: string) => Database.Database
  /** The window that shows runs. Nothing starts while there is none. */
  getWindow: () => BrowserWindow | undefined
}

interface StartRow {
  pipeline_name: string
  entry_point_id: string
  settings: string | null
  handled_until: number | null
  missed_at: number | null
  missed_count: number
  problem: string | null
}

/** Why a pipeline starts. */
interface Reason {
  /** In words, to follow "Started by". */
  by: string
  chain?: string[]
  uncommitted?: boolean
}

type Key = Pick<StartRow, 'pipeline_name' | 'entry_point_id'>

// ---- What a person turned on -------------------------------------------------

export function listAutomaticStarts(db: Database.Database): AutomaticStart[] {
  const rows = db.prepare('SELECT * FROM automatic_starts').all() as StartRow[]
  return rows.map((row) => ({
    pipelineName: row.pipeline_name,
    entryPointId: row.entry_point_id,
    missedAt: row.missed_at,
    missedCount: row.missed_count,
    problem: row.problem
  }))
}

export function setAutomaticStartOn(db: Database.Database, pipelineName: string, entryPointId: string, on: boolean): void {
  db.prepare(
    on
      ? 'INSERT OR IGNORE INTO automatic_starts (pipeline_name, entry_point_id) VALUES (?, ?)'
      : 'DELETE FROM automatic_starts WHERE pipeline_name = ? AND entry_point_id = ?'
  ).run(pipelineName, entryPointId)
}

export function renameAutomaticStarts(db: Database.Database, from: string, to: string): void {
  db.prepare('UPDATE OR REPLACE automatic_starts SET pipeline_name = ? WHERE pipeline_name = ?').run(to, from)
}

function update(db: Database.Database, key: Key, values: Partial<StartRow>): void {
  const names = Object.keys(values)
  db.prepare(
    `UPDATE automatic_starts SET ${names.map((name) => `${name} = @${name}`).join(', ')}
     WHERE pipeline_name = @pipeline_name AND entry_point_id = @entry_point_id`
  ).run({ ...values, pipeline_name: key.pipeline_name, entry_point_id: key.entry_point_id })
}

// ---- Starting ----------------------------------------------------------------

export class AutomaticStarts {
  /** Projects looked at since the window opened. The first look finds what was missed. */
  private readonly seen = new Set<string>()
  private readonly files = new Map<string, { version: string; entries: Map<string, EntryPoint[]> }>()
  private readonly events = new StartEvents()
  private busy = false
  private timer: ReturnType<typeof setInterval> | undefined

  constructor(private readonly params: AutomaticStartsParams) {}

  begin(): void {
    const look = async (): Promise<void> => {
      // git can take longer than the time between two checks.
      if (this.busy) return
      this.busy = true
      await this.check(Date.now()).finally(() => (this.busy = false))
    }
    void look()
    this.timer = setInterval(() => void look(), CHECK_EVERY_MS)
  }

  end(): void {
    clearInterval(this.timer)
    this.events.forgetAll()
  }

  async check(now: number): Promise<void> {
    if (this.params.getWindow() == null) {
      this.seen.clear()
      this.events.forgetAll()
      return
    }
    for (const project of this.params.globalDb.prepare('SELECT id, name, path FROM projects').all() as Project[]) {
      try {
        await this.checkProject(project, now)
      } catch (err) {
        // The next check tries again; the other projects must not wait for it.
        // eslint-disable-next-line no-console
        console.error(`[shopfloor] could not check the starts of ${project.path}:`, err)
      }
    }
  }

  /** Answers the question about missed starts: run once now, or leave it. */
  async answer(projectId: string, pipelineName: string, entryPointId: string, run: boolean): Promise<void> {
    const project = this.params.globalDb.prepare('SELECT id, name, path FROM projects WHERE id = ?').get(projectId) as
      | Project
      | undefined
    if (project == null) throw new Error(`Project not found: ${projectId}`)
    const db = this.params.getProjectDb(project.path)
    update(db, { pipeline_name: pipelineName, entry_point_id: entryPointId }, { missed_at: null, missed_count: 0, problem: null })
    this.events.allow(keyOf(projectId, pipelineName, entryPointId))
    if (!run) return
    const entry = this.entriesOf(project)?.get(pipelineName)?.find((e) => e.id === entryPointId)
    if (entry == null) throw new Error('This start is no longer in shopfloor.yaml.')
    await this.start(project, pipelineName, entry, { by: `${bySchedule(entry)}, after a missed start` })
  }

  private async checkProject(project: Project, now: number): Promise<void> {
    // Opening the database would create it, and the folder of a project that is gone.
    if (!existsSync(join(project.path, '.shopfloor', 'state.db'))) return
    const db = this.params.getProjectDb(project.path)
    // Also when nobody looks at the board
    noteMoves(db)
    const rows = db.prepare('SELECT * FROM automatic_starts').all() as StartRow[]
    if (rows.length === 0) {
      this.seen.add(project.id)
      this.events.forget(project.id)
      return
    }
    const entries = this.entriesOf(project)
    // Unreadable just now: what passes meanwhile is found once it can be read.
    if (entries == null) return
    const firstLook = !this.seen.has(project.id)
    this.seen.add(project.id)

    const byKey = new Map<string, { row: StartRow; entry: EntryPoint }>()
    for (const row of rows) {
      const entry = entries.get(row.pipeline_name)?.find((e) => e.id === row.entry_point_id)
      if (entry == null || !isAutomatic(entry)) continue
      if (entry.kind === 'event') byKey.set(keyOf(project.id, row.pipeline_name, entry.id), { row, entry })
      else if (entry.schedule != null) {
        await this.checkSchedule(project, db, row, { ...entry, schedule: entry.schedule }, now, firstLook)
      }
    }

    const onEvents = [...byKey].map(([key, { row, entry }]): EventStart => ({ key, pipelineName: row.pipeline_name, entry }))
    for (const event of await this.events.due(project, db, onEvents, now)) {
      const start = byKey.get(event.key)
      if (start == null) continue
      if ('problem' in event) update(db, start.row, { problem: event.problem })
      else await this.tryToStart(project, db, start.row, start.entry, event)
    }
  }

  private async tryToStart(project: Project, db: Database.Database, row: StartRow, entry: EntryPoint, reason: Reason): Promise<void> {
    try {
      await this.start(project, row.pipeline_name, entry, reason)
      update(db, row, { problem: null })
    } catch (err) {
      update(db, row, { problem: `Could not start. ${err instanceof Error ? err.message : String(err)}` })
    }
  }

  private async checkSchedule(
    project: Project,
    db: Database.Database,
    row: StartRow,
    entry: EntryPoint & { schedule: string },
    now: number,
    firstLook: boolean
  ): Promise<void> {
    const settings = `${entry.schedule} ${entry.timeZone ?? ''}`
    if (row.settings !== settings || row.handled_until == null) {
      // New, or changed: it counts from now.
      update(db, row, { settings, handled_until: now, missed_at: null, missed_count: 0, problem: null })
      return
    }

    const due = startsBetween(entry.schedule, entry.timeZone, row.handled_until, now)
    const latest = due.at(-1)
    if (latest == null) return

    const onTime = !firstLook && now - latest <= ON_TIME_MS
    const missed = onTime ? due.slice(0, -1) : due
    // Before starting: a start that fails must not be tried again at every check.
    update(db, row, {
      handled_until: latest,
      ...(missed.length > 0 ? { missed_at: missed[missed.length - 1], missed_count: row.missed_count + missed.length } : {})
    })
    if (!onTime) return
    await this.tryToStart(project, db, row, entry, { by: bySchedule(entry) })
  }

  private async start(project: Project, pipelineName: string, entry: EntryPoint, reason: Reason): Promise<void> {
    const db = this.params.getProjectDb(project.path)
    const waiting = db
      .prepare(
        `SELECT 1 FROM runs WHERE status = 'queued' AND pipeline_name = ? AND started_by IS NOT NULL
         AND json_extract(launch_params, '$.entryPointId') = ?`
      )
      .get(pipelineName, entry.id)
    // One waiting run does the same work as two.
    if (waiting != null) return

    const win = this.params.getWindow()
    if (win == null) throw new Error('Shopfloor has no open window.')
    flushAstServices()
    const { config, errors } = parseShopfloorYaml(readFileSync(join(project.path, 'shopfloor.yaml'), 'utf8'), pipelineName)
    if (config == null || errors.length > 0) throw new Error(`Invalid shopfloor.yaml: ${errors[0]?.message ?? 'parse failed'}`)

    ensureProjectRow(db, project)
    const taskId = crypto.randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO tasks (id, project_id, title, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', ?, ?)`
    ).run(taskId, project.id, entry.task ?? pipelineName, `Started by ${reason.by}.`, now, now)
    await submitRun({
      db,
      globalDb: this.params.globalDb,
      win,
      projectId: project.id,
      projectPath: project.path,
      taskId,
      config,
      pipelineName,
      entryPointId: entry.id,
      startedBy: reason.by,
      startChain: [...(reason.chain ?? []), keyOf(project.id, pipelineName, entry.id)],
      uncommitted: reason.uncommitted
    })
  }

  /** The starts of each pipeline in the project's file, or null while it can't be read. */
  private entriesOf(project: Project): Map<string, EntryPoint[]> | null {
    const path = join(project.path, 'shopfloor.yaml')
    try {
      const { mtimeMs, size } = statSync(path)
      const version = `${mtimeMs} ${size}`
      const known = this.files.get(path)
      if (known?.version === version) return known.entries
      const entries = readEntryPoints(readFileSync(path, 'utf8'))
      this.files.set(path, { version, entries })
      return entries
    } catch {
      return null
    }
  }
}

function bySchedule(entry: EntryPoint): string {
  return `a schedule, ${describeStart(entry)}`
}

/** Names one entry point among those of all projects. */
function keyOf(projectId: string, pipelineName: string, entryPointId: string): string {
  return `${projectId}/${pipelineName}/${entryPointId}`
}

function readEntryPoints(yaml: string): Map<string, EntryPoint[]> {
  const file = parse(yaml) as { pipelines?: Record<string, { entryPoints?: unknown } | null> } | null
  return new Map(
    Object.entries(file?.pipelines ?? {}).map(([name, pipeline]) => [
      name,
      Array.isArray(pipeline?.entryPoints) ? pipeline.entryPoints.map(decodeEntryPoint) : []
    ])
  )
}

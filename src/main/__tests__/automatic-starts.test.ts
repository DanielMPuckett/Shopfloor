import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import { getDatabase } from '../db/database'
import {
  AutomaticStarts,
  listAutomaticStarts,
  renameAutomaticStarts,
  setAutomaticStartOn
} from '../pipeline/automatic-starts'

const { submitRun } = vi.hoisted(() => ({ submitRun: vi.fn() }))
vi.mock('electron', () => ({ app: { getPath: vi.fn(() => ':memory:') } }))
vi.mock('../pipeline/runner', () => ({ submitRun }))

const at = (iso: string): number => Date.parse(iso)
const MINUTE = 60_000

let root: string
let globalDb: Database.Database
let db: Database.Database
let window: BrowserWindow | undefined
let starts: AutomaticStarts

const newSession = (): AutomaticStarts => new AutomaticStarts({ globalDb, getProjectDb: () => db, getWindow: () => window })
const row = (): ReturnType<typeof listAutomaticStarts>[number] => listAutomaticStarts(db)[0]
const titles = (): unknown[] => db.prepare('SELECT title FROM tasks ORDER BY rowid').all().map((t) => (t as { title: string }).title)

function writeYaml(entry: string): void {
  writeFileSync(
    join(root, 'shopfloor.yaml'),
    `version: 1
project: { name: test }
pipelines:
  nightly:
    nodes:
      - id: a
        name: a
        step: { type: custom, name: a, exec: echo hi }
        inputPorts: [{ id: in, type: any, minItems: 0 }]
        outputPorts: [{ id: out, type: any, minItems: 0 }]
        rules: []
    edges: []
    entryPoints:
      - ${entry}
`
  )
}

beforeEach(() => {
  submitRun.mockReset().mockResolvedValue({ runId: 'r' })
  root = mkdtempSync(join(tmpdir(), 'shopfloor-starts-'))
  mkdirSync(join(root, '.shopfloor'))
  // Only shows that the project was opened before. The databases are in memory, so that no test waits for the disk.
  writeFileSync(join(root, '.shopfloor', 'state.db'), '')
  globalDb = getDatabase(':memory:', 'global')
  db = getDatabase(':memory:', 'project')
  globalDb.prepare("INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'test', ?, 0, 0)").run(root)
  window = {} as BrowserWindow
  starts = newSession()
  writeYaml('{ id: s, kind: schedule, targetNodeId: a, schedule: "0 9 * * *", timeZone: UTC, task: Check the links }')
})

afterEach(() => {
  globalDb.close()
  db.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
})

/** Turned on the day before, and seen by the app. */
async function turnOn(): Promise<void> {
  setAutomaticStartOn(db, 'nightly', 's', true)
  await starts.check(at('2026-01-09T12:00Z'))
}

describe('a schedule', () => {
  it('stays off until a person turns it on', async () => {
    await starts.check(at('2026-01-09T12:00Z'))
    await starts.check(at('2026-01-10T09:00Z'))
    expect(submitRun).not.toHaveBeenCalled()
  })

  it('starts its pipeline once, at its time', async () => {
    await turnOn()
    await starts.check(at('2026-01-10T08:59:59Z'))
    expect(submitRun).not.toHaveBeenCalled()
    await starts.check(at('2026-01-10T09:00:03Z'))
    await starts.check(at('2026-01-10T09:00:08Z'))
    expect(submitRun).toHaveBeenCalledTimes(1)
    expect(submitRun.mock.calls[0][0]).toMatchObject({
      projectId: 'p',
      pipelineName: 'nightly',
      entryPointId: 's',
      startedBy: 'a schedule, every day at 09:00'
    })
    expect(titles()).toEqual(['Check the links'])
    expect(row().missedAt).toBeNull()
  })

  it('does not start when paused', async () => {
    await turnOn()
    setAutomaticStartOn(db, 'nightly', 's', false)
    await starts.check(at('2026-01-10T09:00Z'))
    // Turning it on again doesn't bring back what passed.
    setAutomaticStartOn(db, 'nightly', 's', true)
    await starts.check(at('2026-01-10T09:01Z'))
    await starts.check(at('2026-01-10T09:02Z'))
    expect(submitRun).not.toHaveBeenCalled()
    expect(row().missedAt).toBeNull()
  })

  it('reports what passed while the app was closed, and runs nothing by itself', async () => {
    await turnOn()
    starts = newSession()
    await starts.check(at('2026-01-12T09:01Z'))
    expect(submitRun).not.toHaveBeenCalled()
    expect(row()).toMatchObject({ missedAt: at('2026-01-12T09:00Z'), missedCount: 3 })

    // The next one starts as usual, and the question stays.
    await starts.check(at('2026-01-13T09:00Z'))
    expect(submitRun).toHaveBeenCalledTimes(1)
    expect(row().missedCount).toBe(3)
  })

  it('runs a missed start once if the person wants it', async () => {
    await turnOn()
    starts = newSession()
    await starts.check(at('2026-01-12T10:00Z'))
    await starts.answer('p', 'nightly', 's', true)
    expect(submitRun).toHaveBeenCalledTimes(1)
    expect(row()).toMatchObject({ missedAt: null, missedCount: 0 })
    await starts.check(at('2026-01-12T10:01Z'))
    expect(submitRun).toHaveBeenCalledTimes(1)
  })

  it('leaves a missed start if the person skips it', async () => {
    await turnOn()
    starts = newSession()
    await starts.check(at('2026-01-12T10:00Z'))
    await starts.answer('p', 'nightly', 's', false)
    expect(submitRun).not.toHaveBeenCalled()
    expect(row().missedAt).toBeNull()
  })

  it('asks about a start that passed while the computer slept or no window was open', async () => {
    await turnOn()
    await starts.check(at('2026-01-10T09:30Z'))
    expect(row().missedCount).toBe(1)

    window = undefined
    await starts.check(at('2026-01-11T09:00Z'))
    window = {} as BrowserWindow
    await starts.check(at('2026-01-11T09:01Z'))
    expect(row().missedCount).toBe(2)
    expect(submitRun).not.toHaveBeenCalled()
  })

  it('counts from now when its time changes', async () => {
    await turnOn()
    writeYaml('{ id: s, kind: schedule, targetNodeId: a, schedule: "0 11 * * *", timeZone: UTC }')
    await starts.check(at('2026-01-10T12:00Z'))
    expect(row().missedAt).toBeNull()
    await starts.check(at('2026-01-11T11:00Z'))
    expect(submitRun).toHaveBeenCalledTimes(1)
    // No task text: the pipeline's name.
    expect(titles()).toEqual(['nightly'])
  })

  it('starts once on the days the clocks change', async () => {
    writeYaml('{ id: s, kind: schedule, targetNodeId: a, schedule: "30 1 * * *", timeZone: America/New_York }')
    setAutomaticStartOn(db, 'nightly', 's', true)
    // The night of 1 November 2026 has 01:30 twice.
    for (let now = at('2026-11-01T00:00Z'); now < at('2026-11-02T00:00Z'); now += MINUTE) await starts.check(now)
    expect(submitRun).toHaveBeenCalledTimes(1)
  })

  it('says why a start failed, and does not repeat it at every check', async () => {
    await turnOn()
    submitRun.mockRejectedValue(new Error('No disk'))
    await starts.check(at('2026-01-10T09:00Z'))
    await starts.check(at('2026-01-10T09:01Z'))
    expect(submitRun).toHaveBeenCalledTimes(1)
    expect(row().problem).toBe('Could not start. No disk')

    await starts.answer('p', 'nightly', 's', false)
    expect(row().problem).toBeNull()
  })

  it('does not line up a second run behind one that still waits', async () => {
    await turnOn()
    db.prepare("INSERT INTO projects (id, name, path, created_at, updated_at) VALUES ('p', 'test', ?, 0, 0)").run(root)
    db.prepare("INSERT INTO tasks (id, project_id, title, status, created_at, updated_at) VALUES ('t', 'p', 't', 'pending', 0, 0)").run()
    db.prepare(
      `INSERT INTO runs (id, task_id, status, pipeline_name, launch_params, started_by)
       VALUES ('q', 't', 'queued', 'nightly', '{"entryPointId":"s"}', 'a schedule')`
    ).run()
    await starts.check(at('2026-01-10T09:00Z'))
    expect(submitRun).not.toHaveBeenCalled()
    expect(row().problem).toBeNull()
  })

  it('stays on when its pipeline gets a new name', async () => {
    await turnOn()
    renameAutomaticStarts(db, 'nightly', 'weekly')
    expect(row()).toMatchObject({ pipelineName: 'weekly', entryPointId: 's' })
  })
})

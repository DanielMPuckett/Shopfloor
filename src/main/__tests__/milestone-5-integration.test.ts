import { defined } from '../../shared/testing/defined'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import type { IpcMainInvokeEvent } from 'electron'
import { getDatabase } from '../db/database'
import type Database from 'better-sqlite3'
import type { GraphNode, Edge, EntryPoint, ShopfloorConfig, Rule } from '../../shared/pipeline-types'
import { saveToolingConfig } from '../game/tech-debt/tooling-resolver'

// ---------------------------------------------------------------------------
// M5-11 — Integration & regression sweep.
//
// Every M5 ticket (M5-01..M5-10) already has its own reviewed unit/isolated
// coverage. This file does not re-test any of that in isolation — it composes
// the four groupings named in the M5-11 handoff through the real entry points
// a developer or the UI would actually use (the real `ipcMain.handle`
// capture + `invoke()`, or the composed service function the handler itself
// calls — e.g. `submitRun`/`runEvaluation`), never a shortcut that bypasses
// the queue/worktree-lifecycle machinery:
//
//  1. Rework signal (M5-01, `retry_task`) -> metrics (M5-03), through a real
//     `executePipeline` run driven by `runs:submit`, read back through the
//     real `metrics:get-pipeline` handler.
//  2. Merge attribution (M5-02) -> metrics (M5-03), including a
//     rejected-suggestion case, through `github:merge-pull-request` and
//     `held-after-merge:confirm`/`reject`. The automatic (git-blame)
//     suggestion half of this composition is itself driven through a real
//     triggered run (`runs:submit` -> `executePipeline`'s post-run
//     static-analysis scan, wired by M5-12) rather than calling
//     `recordMergeAttributionSuggestions` directly — see the gap note below.
//  3. Evaluation matrix (M5-09) across 2+ models, through the real
//     `evaluation:run` handler: run-limit consumption, worktree disposal,
//     Hub/Board exclusion (`tasks:list`), and genuine per-provider usage —
//     including one model whose usage comes back "unavailable" (simulating
//     the Codex/Grok Build fallback path, not just the happy path).
//  4. Rewrite-skill proposal gate (M5-10): a real triggered run produces a
//     pending proposal (not a direct write), approved through
//     `rewrite-skill-proposals:approve`; a second real run whose dimension is
//     governed by a `tier: 'locked'` rule is hard-refused at
//     proposal-creation time.
//
// Both gaps noted in earlier drafts of this file are now closed:
//   - The automatic git-blame-suggestion path now has a live production
//     trigger: M5-12 wired `runStaticAnalysis`/`syncBossesForProject` into
//     `executePipeline`'s real post-run completion block (gated on
//     `!ctx.isEvaluation`), which immediately feeds any newly-spawned boss
//     findings into `recordMergeAttributionSuggestions`. Composition #2 below
//     exercises this end-to-end: it drives a real third run through
//     `runs:submit`/`executePipeline` with a real `ToolingConfig` (persisted
//     via `saveToolingConfig`) and a mocked lint-tool (`child_process.spawn`)
//     + git-blame (`child_process.execFile`) output, and reads the resulting
//     suggestions back through `getPendingSuggestions` — never by calling
//     `recordMergeAttributionSuggestions` directly. See `pipeline.test.ts`'s
//     own M5-12 completion-path test for the same pattern this one follows.
//   - "Which pipeline produced a run" now has a real schema column
//     (`runs.pipeline_name`, migration v16) and `resolveRunIdsForPipeline`
//     filters on it directly (no more project-wide proxy) — kept here as a
//     resolved note since every composition below submits through the real
//     `runs:submit` path, which persists it correctly.
//
// Mocking strategy: only the process boundary this app always draws when
// testing real pipeline/worktree code is replaced (electron, child_process,
// the provider registry, the GitHub network call) — never `../worktree/manager`,
// `../output/branch-output`, `../pipeline/runner`, `../pipeline/evaluation-service`,
// `../game/trigger-orchestrator`, `../game/held-after-merge`,
// `../game/rewrite-skill-proposals`, or `../ipc/handlers` themselves, since
// those are exactly the real code this sweep exists to prove composes.
// `child_process.execFile` stands in for git (worktree add/push/blame/etc,
// same convention `worktree.test.ts`/`milestone-4-integration.test.ts` already
// use). `child_process.spawn` stands in for the M5-12 static-analysis scan's
// lint-tool invocation (composition #2 only — every other test leaves it
// returning nothing, since the scan's default-seeded empty `ToolingConfig`
// never calls it; see the `beforeEach` note below on why that default exists).
// `execSync` is left undefined by the mock since nothing here needs a real
// dev server, and `critic-agent.ts`'s `execSync('git diff...')` call (part of
// the always-on, non-evaluation post-run side effects) is expected to throw
// into its own try/catch and no-op, not something this sweep needs to
// exercise.
// ---------------------------------------------------------------------------

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
const registeredHandlers = new Map<string, Handler>()

const { mockExecFile, mockSpawn, mockExecute, mockGetProvider, mockMergePullRequest } = vi.hoisted(() => ({
  mockExecFile: vi.fn(),
  mockSpawn: vi.fn(),
  mockExecute: vi.fn(),
  mockGetProvider: vi.fn(),
  mockMergePullRequest: vi.fn()
}))

function makeMockWin(): { webContents: { send: ReturnType<typeof vi.fn> } } {
  return { webContents: { send: vi.fn() } }
}
let win: ReturnType<typeof makeMockWin>

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/tmp/test-shopfloor'), getVersion: vi.fn(() => '0.1.0') },
  dialog: {},
  ipcMain: {
    handle: vi.fn((channel: string, handler: Handler) => {
      registeredHandlers.set(channel, handler)
    })
  },
  BrowserWindow: { getAllWindows: vi.fn(() => [win]) }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: {
    autoDownload: true,
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
    on: vi.fn()
  }
}))

vi.mock('child_process', () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
  spawn: (...args: unknown[]) => mockSpawn(...args)
}))

vi.mock('../providers/registry', () => ({
  providerRegistry: { get: (...args: unknown[]) => mockGetProvider(...args), getStatuses: vi.fn(() => []) }
}))

vi.mock('../integrations/github', () => ({
  mergePullRequest: (...args: unknown[]) => mockMergePullRequest(...args)
}))

// ---------------------------------------------------------------------------
// git blame routing — keyed by file path, controllable per test. Any git
// call that isn't a blame (`worktree add`, `add -A`, `diff --staged --quiet`,
// `commit`, `push`, `remote get-url`, `worktree remove`, `branch -D`, ...)
// succeeds trivially, same as `milestone-4-integration.test.ts`'s own
// `defaultExecFileMock`.
// ---------------------------------------------------------------------------
const blameShaByFile = new Map<string, string>()

function defaultExecFileMock(): void {
  mockExecFile.mockImplementation((...args: unknown[]) => {
    const callback = args[args.length - 1] as (err: Error | null, out?: { stdout: string; stderr: string }) => void
    const cmdArgs = args[1] as string[] | undefined
    if (Array.isArray(cmdArgs) && cmdArgs.includes('blame')) {
      const file = cmdArgs[cmdArgs.length - 1]
      const sha = blameShaByFile.get(file) ?? '0'.repeat(40)
      callback(null, { stdout: `${sha} 1 1 1\n`, stderr: '' })
      return
    }
    if (Array.isArray(cmdArgs) && cmdArgs.includes('get-url')) {
      callback(null, { stdout: 'https://github.com/acme/widgets.git\n', stderr: '' })
      return
    }
    if (Array.isArray(cmdArgs) && cmdArgs.includes('--staged')) {
      // git's way of saying that the run changed something
      callback(Object.assign(new Error('exit code 1'), { code: 1 }))
      return
    }
    callback(null, { stdout: '', stderr: '' })
  })
}

// ---------------------------------------------------------------------------
// Fake lint-tool child process for the M5-12 static-analysis scan
// (`child_process.spawn`) — same EventEmitter/PassThrough-stream shape
// `pipeline.test.ts`'s own `makeFakeChild` uses, since that is exactly the
// `execCommand` consumer (`static-analysis.ts`) this sweep now drives for
// real rather than mocking around.
// ---------------------------------------------------------------------------
function makeFakeChild(stdoutLines: string[] = []): EventEmitter & { stdout: PassThrough; stderr: PassThrough } {
  const child = new EventEmitter() as EventEmitter & { stdout: PassThrough; stderr: PassThrough }
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  setImmediate(() => {
    for (const line of stdoutLines) child.stdout.write(line + '\n')
    child.stdout.end()
    child.stderr.end()
  })
  setImmediate(() => setImmediate(() => child.emit('close', 0)))
  return child
}

function invoke(channel: string, ...args: unknown[]): unknown {
  const handler = registeredHandlers.get(channel)
  if (!handler) throw new Error(`No handler registered for channel: ${channel}`)
  return handler({} as IpcMainInvokeEvent, ...args)
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor<T>(fn: () => T | null | undefined, timeoutMs = 5000): Promise<T> {
  const start = Date.now()
  for (;;) {
    const result = fn()
    if (result != null) return result
    if (Date.now() - start > timeoutMs) throw new Error('Timed out waiting for condition')
    await sleep(10)
  }
}

function runRow(db: Database.Database, runId: string): { status: string; branch_name: string | null } {
  return db.prepare('SELECT status, branch_name FROM runs WHERE id = ?').get(runId) as {
    status: string
    branch_name: string | null
  }
}

async function waitForRunTerminal(db: Database.Database, runId: string): Promise<void> {
  await waitFor(() => {
    const row = runRow(db, runId)
    return row.status === 'success' || row.status === 'failed' ? row : null
  })
}

function writeShopfloorYaml(projectPath: string, yaml: string): void {
  mkdirSync(projectPath, { recursive: true })
  writeFileSync(join(projectPath, 'shopfloor.yaml'), yaml)
}

function registerProject(projectPath: string): { id: string } {
  return invoke('projects:register', projectPath) as { id: string }
}

function createTask(projectId: string, title: string): { id: string } {
  return invoke('tasks:create', projectId, { title, description: '' }) as { id: string }
}

async function submitRunViaHandler(taskId: string, pipelineName = 'default'): Promise<{ runId: string }> {
  return (await invoke('runs:submit', taskId, pipelineName)) as { runId: string }
}

describe('Milestone 5 — integration & regression sweep (M5-11)', () => {
  let db: Database.Database
  let scratchRoot: string

  beforeEach(async () => {
    registeredHandlers.clear()
    db = getDatabase(':memory:')
    win = makeMockWin()
    scratchRoot = mkdtempSync(join(tmpdir(), 'shopfloor-m5-integration-'))
    defaultExecFileMock()
    mockSpawn.mockReset()
    blameShaByFile.clear()
    mockExecute.mockReset()
    mockGetProvider.mockReset().mockReturnValue({ name: 'ollama', execute: mockExecute })
    mockMergePullRequest.mockReset()

    const { registerHandlers } = await import('../ipc/handlers')
    registerHandlers(db)

    // M5-12: every real (non-evaluation) run now triggers the boss-fight
    // static-analysis scan from `executePipeline`'s post-run block. Pre-seed
    // an empty `ToolingConfig` so that scan's fallback (`detectLanguages`,
    // real synchronous fs access against this test's scratch paths) is never
    // exercised by the three compositions that don't care about it — only
    // composition #2 overrides this with a real tool config for the one run
    // meant to produce a finding. Without this, `pipeline.test.ts`'s own
    // M5-12 implementation note documents a reproducible native
    // better-sqlite3/worker-teardown crash under repeated real `fs` calls in
    // this test runner; the same risk applies here since every composition
    // drives multiple real runs.
    saveToolingConfig(db, { tools: [] })
  })

  afterEach(() => {
    db.close()
    rmSync(scratchRoot, { recursive: true, force: true })
  })

  // =========================================================================
  // 1. Rework signal (M5-01) -> metrics (M5-03)
  // =========================================================================
  it('a real retry_task trigger marks a run hadRework: true, and metrics:get-pipeline reflects it', async () => {
    const projectPath = join(scratchRoot, 'rework-project')
    writeShopfloorYaml(
      projectPath,
      `
version: 1
project:
  name: rework-test
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: invoke-model
        name: Run agent
        model: ollama/base-model
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions:
    - name: quality
      trigger_rewrite_below: B
      on_trigger: [retry_task]
  triggers:
    after_every: true
`.trim()
    )
    const { id: projectId } = registerProject(projectPath)

    // First grading call fails the dimension (triggers retry_task); every
    // grading call after that passes, so the retried run doesn't loop again.
    const gradeQueue = ['F']
    mockExecute.mockImplementation((step: { name: string }) => {
      return (async function* () {
        if (step.name === 'grading') {
          const grade = gradeQueue.shift() ?? 'A'
          yield { type: 'token' as const, content: JSON.stringify([{ dimension: 'quality', grade, rationale: 'needs work' }]) }
          return
        }
        yield { type: 'token' as const, content: 'done', inputTokens: 5, outputTokens: 7 }
      })()
    })

    const taskA = createTask(projectId, 'Task A')
    const { runId: runA } = await submitRunViaHandler(taskA.id)
    await waitForRunTerminal(db, runA)
    expect(runRow(db, runA).status).toBe('success')

    // The retry resubmits the same task — a second run row appears for it.
    const runA2 = await waitFor(() => {
      const row = db
        .prepare(`SELECT id FROM runs WHERE task_id = ? AND id != ?`)
        .get(taskA.id, runA) as { id: string } | undefined
      return row?.id ?? null
    })
    await waitForRunTerminal(db, runA2)
    expect(runRow(db, runA2).status).toBe('success')

    const taskB = createTask(projectId, 'Task B')
    const { runId: runB } = await submitRunViaHandler(taskB.id)
    await waitForRunTerminal(db, runB)

    const { getHadRework } = await import('../game/rework-signals')
    // The real signal: `grade_results.trigger_action = 'retry_task'`, written
    // by the real `dispatchTriggerActions` call inside `maybeRunAutomaticGrading`
    // — not poked in directly.
    expect(getHadRework(db, runA)).toBe(true)
    expect(getHadRework(db, runA2)).toBe(false)
    expect(getHadRework(db, runB)).toBe(false)

    // Read back through the real `metrics:get-pipeline` handler, not
    // `getHadRework` directly.
    const metrics = invoke('metrics:get-pipeline', {
      projectPath,
      projectId,
      pipelineName: 'default'
    }) as { runCount: number; effectiveness: { noReworkRate: number | null } }

    expect(metrics.runCount).toBe(3)
    expect(metrics.effectiveness.noReworkRate).toBeCloseTo(2 / 3)
  })

  // =========================================================================
  // 2. Merge attribution (M5-02) -> metrics (M5-03), including a rejected
  //    suggestion that must not count as a confirmed/flagged problem.
  // =========================================================================
  it('a real merge is attributed, a confirmed and a rejected suggestion resolve correctly, and metrics reflect it', async () => {
    const projectPath = join(scratchRoot, 'merge-project')
    writeShopfloorYaml(
      projectPath,
      `
version: 1
project:
  name: merge-test
  output:
    mode: branch
pipelines:
  default:
    steps:
      - type: invoke-model
        name: Run agent
        model: ollama/base-model
gates: {}
environment:
  ports: []
integrations:
  github:
    repo: acme/widgets
improvement_loop:
  dimensions: []
  triggers:
    manual: true
`.trim()
    )
    const { id: projectId } = registerProject(projectPath)

    mockExecute.mockImplementation(() =>
      (async function* () {
        yield { type: 'token' as const, content: 'done', inputTokens: 1, outputTokens: 1 }
      })()
    )

    const taskM = createTask(projectId, 'Task M')
    const { runId: runM } = await submitRunViaHandler(taskM.id)
    await waitForRunTerminal(db, runM)
    const branchM = await waitFor(() => runRow(db, runM).branch_name)

    const taskN = createTask(projectId, 'Task N')
    const { runId: runN } = await submitRunViaHandler(taskN.id)
    await waitForRunTerminal(db, runN)
    const branchN = await waitFor(() => runRow(db, runN).branch_name)

    const SHA_M = 'a'.repeat(40)
    const SHA_N = 'b'.repeat(40)

    // Real merge through the real IPC handler — the network call is mocked
    // (same boundary M5-02's own handlers.test.ts coverage mocks), everything
    // after that (branch -> run resolution, `run_merges` persistence) is real.
    mockMergePullRequest.mockResolvedValueOnce({ merged: true, sha: SHA_M, message: 'merged' })
    const mergeResultM = invoke('github:merge-pull-request', {
      projectPath,
      prNumber: 1,
      params: {},
      headRef: branchM
    })
    await expect(mergeResultM).resolves.toMatchObject({ runId: runM })

    mockMergePullRequest.mockResolvedValueOnce({ merged: true, sha: SHA_N, message: 'merged' })
    const mergeResultN = invoke('github:merge-pull-request', {
      projectPath,
      prNumber: 2,
      params: {},
      headRef: branchN
    })
    await expect(mergeResultN).resolves.toMatchObject({ runId: runN })

    // The automatic (git-blame) path — M5-12 wired this into the real
    // `executePipeline` post-run completion block, so it's exercised here
    // through a third real triggered run rather than calling
    // `recordMergeAttributionSuggestions` directly (see the file header
    // comment). `findIntroducingCommitSha` resolves each finding's file to
    // the SHA this test controls via `blameShaByFile`.
    blameShaByFile.set('src/app.ts', SHA_M)
    blameShaByFile.set('src/other.ts', SHA_N)

    // A real tool config so the scan's lint invocation is genuine (not a
    // fallback real-fs language detection against this scratch project).
    saveToolingConfig(db, { tools: [{ language: 'javascript', command: 'npx eslint . --format json' }] })
    // The lint tool's stdout: one real finding per file, each on line 1 (the
    // line `blameShaByFile` above keys its git-blame response by).
    const eslintOutput = JSON.stringify([
      { filePath: 'src/app.ts', messages: [{ line: 1, severity: 2, ruleId: 'rule-m', message: 'm issue' }] },
      { filePath: 'src/other.ts', messages: [{ line: 1, severity: 2, ruleId: 'rule-n', message: 'n issue' }] }
    ])
    mockSpawn.mockReturnValue(makeFakeChild([eslintOutput]))

    // A third real run whose completion fires the real post-run
    // static-analysis scan (`runStaticAnalysis` -> `syncBossesForProject` ->
    // `recordMergeAttributionSuggestions`), never a direct call.
    const taskO = createTask(projectId, 'Task O')
    const { runId: runO } = await submitRunViaHandler(taskO.id)
    await waitForRunTerminal(db, runO)

    const { getPendingSuggestions, isHeldAfterMerge } = await import('../game/held-after-merge')
    const pending = await waitFor(() => {
      const list = getPendingSuggestions(db)
      return list.length >= 2 ? list : null
    })
    const suggestionM = defined(pending.find((p) => p.runId === runM))
    const suggestionN = defined(pending.find((p) => p.runId === runN))
    expect(suggestionM).toBeDefined()
    expect(suggestionN).toBeDefined()

    // Confirm M's suggestion (a real, confirmed problem) through the real
    // handler; reject N's (discarded, not applied) through the real handler.
    invoke('held-after-merge:confirm', { projectPath, id: suggestionM.id })
    invoke('held-after-merge:reject', { projectPath, id: suggestionN.id })

    // `isHeldAfterMerge` is the schema-level canonical read: true means a
    // confirmed/active flag exists (a real, confirmed problem). A rejected
    // suggestion must never flip this to true — confirmed here directly,
    // not inferred from the aggregate metric below.
    expect(isHeldAfterMerge(db, runM)).toBe(true)
    expect(isHeldAfterMerge(db, runN)).toBe(false)

    // Read back through the real `metrics:get-pipeline` handler.
    //
    // NOTE on "held" polarity: `metrics-service.ts`'s own `heldRate` field
    // means the complement of `isHeldAfterMerge` — "held" there means
    // "stayed good, never confirmed as reverted" (see that module's own doc
    // comment on `EffectivenessMetrics.heldRate`). So runM (confirmed
    // problem, `isHeldAfterMerge` true) lands in the *flagged* bucket, and
    // runN (rejected suggestion, `isHeldAfterMerge` false) lands in the
    // *held* bucket — exactly the AC's requirement that a rejected
    // suggestion must not show up as a flagged/confirmed problem.
    const metrics = invoke('metrics:get-pipeline', {
      projectPath,
      projectId,
      pipelineName: 'default'
    }) as { effectiveness: { mergedCount: number; heldRate: number | null; flaggedRate: number | null } }

    expect(metrics.effectiveness.mergedCount).toBe(2)
    expect(metrics.effectiveness.heldRate).toBeCloseTo(0.5) // runN only
    expect(metrics.effectiveness.flaggedRate).toBeCloseTo(0.5) // runM only
  })

  // =========================================================================
  // 3. Evaluation matrix (M5-09): run-limit, worktree disposal, Hub/Board
  //    exclusion, genuine per-provider usage including an "unavailable" row.
  // =========================================================================
  it(
    'a real evaluation run consumes the run-limit, tears down its worktrees, stays off tasks:list, and reports genuine (incl. unavailable) usage',
    async () => {
      const projectPath = join(scratchRoot, 'eval-project')
      writeShopfloorYaml(
        projectPath,
        `
version: 1
project:
  name: eval-test
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: invoke-model
        name: Run agent
        model: ollama/base-model
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions:
    - name: quality
  triggers:
    manual: true
`.trim()
      )
      const { id: projectId } = registerProject(projectPath)

      const { setRunLimit } = await import('../pipeline/run-concurrency-service')
      const { getSessionForRun } = await import('../worktree/manager')
      setRunLimit(db, 1)

      // A controllable provider: every non-grading call blocks until this
      // test explicitly releases it by model name, so run-limit/queue
      // ordering can be asserted mid-flight. The grading call always
      // resolves immediately. A `codex/`- or `grok/`-prefixed model's call
      // never yields token counts at all — simulating the real "no usage
      // mechanism produced a number" fallback (never a fabricated number).
      const releasers = new Map<string, () => void>()
      mockExecute.mockImplementation((step: { name: string; model?: string }) => {
        return (async function* () {
          if (step.name === 'grading') {
            yield {
              type: 'token' as const,
              content: JSON.stringify([{ dimension: 'quality', grade: 'B', rationale: 'fine' }])
            }
            return
          }
          await new Promise<void>((resolve) => releasers.set(step.model ?? '', resolve))
          if (step.model?.startsWith('codex/') || step.model?.startsWith('grok/')) {
            yield { type: 'token' as const, content: 'usage unavailable for this provider' }
          } else {
            yield { type: 'token' as const, content: 'done', inputTokens: 10, outputTokens: 20 }
          }
        })()
      })
      function release(model: string): void {
        const fn = releasers.get(model)
        if (fn == null) throw new Error(`No pending release for "${model}"`)
        releasers.delete(model)
        fn()
      }
      async function waitUntilAwaitingRelease(model: string): Promise<void> {
        await waitFor(() => (releasers.has(model) ? true : null))
      }

      // A real run occupies the project's only run-limit slot first.
      // The blocker run uses the YAML's own authored model (no override).
      const blockerTask = createTask(projectId, 'Real task')
      const { runId: blockerRunId } = await submitRunViaHandler(blockerTask.id)
      await waitUntilAwaitingRelease('ollama/base-model')
      expect(runRow(db, blockerRunId).status).toBe('running')

      // Trigger the evaluation across 2 models (1 happy, 1 "unavailable")
      // through the real `evaluation:run` IPC handler — not called yet,
      // just fired; the project is at its limit, so both must queue.
      const evalPromise = invoke('evaluation:run', {
        projectPath,
        projectId,
        pipelineName: 'default',
        models: ['ollama/model-a', 'codex/model-x']
      }) as Promise<{
        results: Array<{
          model: string
          runId: string
          status: string
          durationMs: number | null
          inputTokens: number | null
          outputTokens: number | null
        }>
      }>

      // Run-limit consumption: both evaluation runs are really queued, no
      // exempt lane — the project's real queued-run count reflects it.
      const queuedCount = await waitFor(() => {
        const n = (db.prepare(`SELECT COUNT(*) as c FROM runs WHERE status = 'queued'`).get() as { c: number }).c
        return n === 2 ? n : null
      })
      expect(queuedCount).toBe(2)

      // Free the slot — the oldest queued run (an evaluation run) starts next.
      release('ollama/base-model')
      await waitForRunTerminal(db, blockerRunId)
      await waitUntilAwaitingRelease('ollama/model-a')
      release('ollama/model-a')
      await waitUntilAwaitingRelease('codex/model-x')
      release('codex/model-x')

      const result = await evalPromise
      expect(result.results).toHaveLength(2)

      const happyRow = defined(result.results.find((r) => r.model === 'ollama/model-a'))
      const unavailableRow = defined(result.results.find((r) => r.model === 'codex/model-x'))
      expect(happyRow.status).toBe('success')
      expect(happyRow.inputTokens).toBe(10)
      expect(happyRow.outputTokens).toBe(20)
      expect(unavailableRow.status).toBe('success')
      // Genuinely unavailable — never a fabricated 0 or guessed number. This
      // traces all the way from the mocked provider's own yielded message
      // (no token fields at all) through `wave_steps` to
      // `evaluation-service.ts`'s `sumOrUnavailable`, not a hardcoded value
      // in the evaluation service itself.
      expect(unavailableRow.inputTokens).toBeNull()
      expect(unavailableRow.outputTokens).toBeNull()

      // Worktree disposal: each evaluation run's own worktree session is
      // marked completed (torn down), same "still resolvable, not deleted"
      // invariant `milestone-4-integration.test.ts` already proved for a
      // normal run's worktree.
      for (const row of result.results) {
        const session = getSessionForRun(db, row.runId)
        expect(session).not.toBeNull()
        expect(defined(session).status).toBe('completed')
      }

      // Hub/Board exclusion: only the real task shows up through the real
      // `tasks:list` handler — neither evaluation run's synthetic task does.
      const tasks = invoke('tasks:list', projectId) as Array<{ title: string }>
      expect(tasks).toHaveLength(1)
      expect(tasks[0].title).toBe('Real task')
    },
    15000
  )

  // =========================================================================
  // 4. Rewrite-skill proposal gate (M5-10): a real triggered run produces a
  //    pending proposal (never a direct write); a locked-rule target is
  //    hard-refused at proposal-creation time, through a real run.
  // =========================================================================
  it('a real trigger creates a pending rewrite-skill proposal, approved through the real handler (never a direct write)', async () => {
    const projectPath = join(scratchRoot, 'rewrite-project')
    writeShopfloorYaml(
      projectPath,
      `
version: 1
project:
  name: rewrite-test
  output:
    mode: local
pipelines:
  default:
    steps:
      - type: invoke-model
        name: Run agent
        model: ollama/base-model
gates: {}
environment:
  ports: []
improvement_loop:
  dimensions:
    - name: doc_quality
      trigger_rewrite_below: B
      on_trigger: [rewrite_skill]
  triggers:
    after_every: true
`.trim()
    )
    const { id: projectId } = registerProject(projectPath)

    mockExecute.mockImplementation((step: { name: string }) => {
      return (async function* () {
        if (step.name === 'grading') {
          yield {
            type: 'token' as const,
            content: JSON.stringify([{ dimension: 'doc_quality', grade: 'F', rationale: 'docs were thin' }])
          }
          return
        }
        if (step.name === 'rewrite-skill') {
          yield { type: 'token' as const, content: '# Doc quality skill\n\nBe more thorough.\n' }
          return
        }
        yield { type: 'token' as const, content: 'done', inputTokens: 1, outputTokens: 1 }
      })()
    })

    const task = createTask(projectId, 'Doc task')
    const { runId } = await submitRunViaHandler(task.id)
    await waitForRunTerminal(db, runId)
    expect(runRow(db, runId).status).toBe('success')

    const targetPath = join(projectPath, '.claude', 'skills', 'doc-quality', 'SKILL.md')
    // Never a direct write — the proposal exists, the file does not, yet.
    expect(existsSync(targetPath)).toBe(false)

    const proposals = await waitFor(() => {
      const list = invoke('rewrite-skill-proposals:list', { projectPath, projectId }) as Array<{
        id: string
        dimension: string
        status: string
        oldContent: string | null
        newContent: string
        rationale: string
      }>
      return list.length > 0 ? list : null
    })
    expect(proposals).toHaveLength(1)
    const proposal = proposals[0]
    expect(proposal.dimension).toBe('doc_quality')
    expect(proposal.status).toBe('pending')
    expect(proposal.newContent).toContain('Be more thorough')
    expect(proposal.rationale).toBe('docs were thin')

    // Approve through the real handler — only now does the file write happen.
    const approved = invoke('rewrite-skill-proposals:approve', { projectPath, id: proposal.id }) as {
      status: string
    }
    expect(approved.status).toBe('approved')
    expect(existsSync(targetPath)).toBe(true)
    expect(readFileSync(targetPath, 'utf8')).toContain('Be more thorough')
  })

  it('a locked-rule-governed dimension is hard-refused at proposal-creation time, through a real run', async () => {
    // `isDimensionGovernedByLockedRule` reads `pipelines[*].nodes[*].rules` —
    // today's YAML parser has no concept of `tier`/`rules` at all (confirmed
    // by grep across `parser.ts`/`ast-service.ts`: neither references
    // `tier` or `rules`), so a locked rule cannot be expressed through a
    // real parsed `shopfloor.yaml` yet. This is a genuine, separate gap from
    // the two called out in the file header — flagging it here rather than
    // silently hand-waving it. The config below is therefore hand-built
    // (same as `trigger-orchestrator.test.ts`'s own `makeConfig` must do for
    // the same reason), but still driven through the real `submitRun` —
    // the composed entry point `runs:submit`'s handler itself calls — so the
    // refusal is proven reachable from a real completed run, not just from
    // `dispatchTriggerActions` called directly (M5-10's own test only did
    // the latter).
    const projectPath = join(scratchRoot, 'locked-project')
    mkdirSync(projectPath, { recursive: true })
    const { id: projectId } = registerProject(projectPath)
    const task = createTask(projectId, 'Locked task')

    mockExecute.mockImplementation((step: { name: string }) => {
      return (async function* () {
        if (step.name === 'grading') {
          yield {
            type: 'token' as const,
            content: JSON.stringify([{ dimension: 'spec_adherence', grade: 'F', rationale: 'off-spec' }])
          }
          return
        }
        if (step.name === 'rewrite-skill') {
          yield { type: 'token' as const, content: '# Should never be written\n' }
          return
        }
        yield { type: 'token' as const, content: 'done', inputTokens: 1, outputTokens: 1 }
      })()
    })

    const lockedRule: Rule = {
      id: 'locked-1',
      kind: 'fallback',
      tier: 'locked',
      governanceScope: 'both',
      condition: { source: 'grade', dimension: 'spec_adherence', threshold: 'C' },
      fallbackEdgeId: 'e1'
    }
    const node: GraphNode = {
      id: 'agent',
      name: 'Run agent',
      step: { type: 'invoke-model', name: 'Run agent', model: 'ollama/base-model' },
      inputPorts: [{ id: 'in', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      outputPorts: [{ id: 'out', type: 'any', minItems: 0, maxItems: null, allowsMixedTypes: true }],
      rules: [lockedRule]
    }
    const edges: Edge[] = []
    const entryPoints: EntryPoint[] = [{ id: 'entry', kind: 'manual', targetNodeId: 'agent' }]
    const config: ShopfloorConfig = {
      version: 1,
      project: { name: 'locked-test', max_worktrees: 2, output: { mode: 'local' } },
      pipelines: { default: { steps: [node.step], nodes: [node], edges, entryPoints } },
      gates: {},
      environment: { ports: [] },
      improvement_loop: {
        dimensions: [{ name: 'spec_adherence', trigger_rewrite_below: 'B', on_trigger: ['rewrite_skill'] }],
        triggers: { after_every: true }
      }
    } as unknown as ShopfloorConfig

    const { submitRun } = await import('../pipeline/runner')
    const { runId } = await submitRun({
      db,
      globalDb: db,
      win: win as never,
      projectId,
      projectPath,
      taskId: task.id,
      config,
      pipelineName: 'default'
    })
    await waitForRunTerminal(db, runId)
    // The refusal is non-fatal to the run itself — it still succeeds.
    expect(runRow(db, runId).status).toBe('success')

    // No proposal was ever created, through the real list handler.
    const proposals = invoke('rewrite-skill-proposals:list', { projectPath, projectId }) as unknown[]
    expect(proposals).toHaveLength(0)

    // No file was written for the locked dimension's target either.
    const targetPath = join(projectPath, '.claude', 'skills', 'spec-adherence', 'SKILL.md')
    expect(existsSync(targetPath)).toBe(false)

    // The refusal is visible, not silently swallowed: a real notification
    // row exists describing it (the one place `maybeRunAutomaticGrading`'s
    // non-fatal try/catch wrapper still lets the developer see it).
    const notification = await waitFor(() => {
      return db.prepare(`SELECT * FROM notifications WHERE run_id = ?`).get(runId) as
        | { dimension: string; suggested_action: string }
        | undefined
    })
    expect(notification.dimension).toBe('spec_adherence')
    expect(notification.suggested_action).toMatch(/locked/i)
  })
})

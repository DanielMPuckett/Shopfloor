import { spawn } from 'child_process'
import { createInterface } from 'readline'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import type { ShopfloorConfig, PipelineStep, InvokeModelStep, RunShellStep, RunTestsStep } from '../../shared/pipeline-types'
import { IPC_CHANNELS, type AgentMessage } from '../../shared/ipc-types'
import type { RunContext as ProviderRunContext } from '../../shared/provider-types'
import { createWorktree } from '../worktree/manager'
import { providerRegistry } from '../providers/registry'
import { writeBranchOutput } from '../output/branch-output'
import { startWaveStep, completeWaveStep, getRecentWaveStepsForProject } from '../game/wave-service'
import { checkAndAutoClearQuestsForRun } from '../game/quest-service'
import { generateChallenge } from '../game/critic-agent'
import { getRecommendations, insertRecommendationIfNew } from '../game/recommendation-engine'

// ---------------------------------------------------------------------------
// Public interface
// ---------------------------------------------------------------------------

export interface PipelineContext {
  db: Database.Database
  globalDb: Database.Database
  win: BrowserWindow
  projectId: string
  projectPath: string
  taskId: string
  runId: string
  config: ShopfloorConfig
  pipelineName: string
}

// Backward-compatible alias kept for any existing callers
export type RunContext = PipelineContext

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function insertMessage(
  db: Database.Database,
  runId: string,
  stepName: string,
  role: AgentMessage['role'],
  type: AgentMessage['type'],
  content: string
): AgentMessage {
  const id = crypto.randomUUID()
  const timestamp = Date.now()
  db.prepare(
    `INSERT INTO agent_messages (id, run_id, step_name, role, type, content, timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, runId, stepName, role, type, content, timestamp)
  return { id, runId, stepName, role, type, content, timestamp }
}

// ---------------------------------------------------------------------------
// Step executor
// ---------------------------------------------------------------------------

async function executeStep(
  step: PipelineStep,
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext
): Promise<{ inputTokens: number | null; outputTokens: number | null }> {
  const { db, win, runId } = ctx

  if (step.type === 'invoke-model') {
    const invokeStep = step as InvokeModelStep
    const [providerName] = (invokeStep.model ?? 'ollama').split('/')
    const provider = providerRegistry.get(providerName)
    if (!provider) throw new Error(`Provider "${providerName}" not found`)

    let inputTokens: number | null = null
    let outputTokens: number | null = null

    try {
      for await (const agentMsg of provider.execute(invokeStep, providerContext)) {
        if (agentMsg.inputTokens != null) inputTokens = agentMsg.inputTokens
        if (agentMsg.outputTokens != null) outputTokens = agentMsg.outputTokens
        const dbType: AgentMessage['type'] =
          agentMsg.type === 'token' || agentMsg.type === 'error' ? agentMsg.type : 'info'
        const role: AgentMessage['role'] =
          agentMsg.type === 'error' ? 'system' : 'assistant'
        const msg = insertMessage(db, runId, step.name, role, dbType, agentMsg.content)
        win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
      }
    } catch (err) {
      if (!step.continue_on_error) throw err
      const msg = insertMessage(
        db,
        runId,
        step.name,
        'system',
        'error',
        (err as Error).message
      )
      win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
    }

    return { inputTokens, outputTokens }
  } else if (step.type === 'run-shell' || step.type === 'run-tests') {
    const command: string =
      step.type === 'run-tests' ? ((step as RunTestsStep).command ?? 'pnpm test') : (step as RunShellStep).command

    await new Promise<void>((resolve, reject) => {
      const child = spawn(command, [], { shell: true, cwd: worktreePath })

      if (child.stdout) {
        const rlOut = createInterface({ input: child.stdout })
        rlOut.on('line', (line) => {
          const msg = insertMessage(db, runId, step.name, 'tool', 'shell-stdout', line)
          win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
        })
      }

      if (child.stderr) {
        const rlErr = createInterface({ input: child.stderr })
        rlErr.on('line', (line) => {
          const msg = insertMessage(db, runId, step.name, 'tool', 'shell-stderr', line)
          win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
        })
      }

      child.on('close', (code) => {
        if (code !== 0 && !step.continue_on_error) {
          reject(new Error(`Command "${command}" exited with code ${code}`))
        } else {
          resolve()
        }
      })

      child.on('error', (err) => {
        if (!step.continue_on_error) {
          reject(err)
        } else {
          resolve()
        }
      })
    })

    return { inputTokens: null, outputTokens: null }
  } else {
    // Unknown step type
    const msg = insertMessage(
      db,
      runId,
      step.name,
      'system',
      'info',
      `Skipping unknown step type: ${step.type}`
    )
    win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
    return { inputTokens: null, outputTokens: null }
  }
}

// ---------------------------------------------------------------------------
// Pipeline executor (public)
// ---------------------------------------------------------------------------

export async function executePipeline(ctx: PipelineContext): Promise<void> {
  const { db, win, runId, pipelineName, config } = ctx

  // 1. Mark run as running
  db.prepare(`UPDATE runs SET status = 'running', started_at = ? WHERE id = ?`).run(
    Date.now(),
    runId
  )

  let handle: Awaited<ReturnType<typeof createWorktree>> | undefined

  try {
    // 2. Fetch task details for the provider context
    const taskRow = db
      .prepare('SELECT title, description FROM tasks WHERE id = ?')
      .get(ctx.taskId) as { title: string; description: string | null } | undefined

    // 3. Create worktree
    handle = await createWorktree({
      db: ctx.db,
      projectPath: ctx.projectPath,
      projectId: ctx.projectId,
      runId: ctx.runId,
      config: ctx.config
    })

    // 4. Build provider-level RunContext from worktree session
    const portAssignments = handle.session.portAssignments ?? {}
    const portEnv: Record<string, string> = {}
    for (const [name, port] of Object.entries(portAssignments)) {
      portEnv[`SHOPFLOOR_PORT_${name.toUpperCase()}`] = String(port)
    }

    const providerContext: ProviderRunContext = {
      taskTitle: taskRow?.title ?? '',
      taskDescription: taskRow?.description ?? '',
      runId,
      worktreePath: handle.path,
      portEnv
    }

    const pipeline = config.pipelines[pipelineName]
    if (pipeline == null) throw new Error(`Pipeline "${pipelineName}" not found in config`)

    // 5. Execute each step sequentially
    for (const step of pipeline.steps) {
      const waveStepId = startWaveStep(db, runId, step.name, step.type)
      win.webContents.send(IPC_CHANNELS.RUN_STEP_STARTED, { runId, stepName: step.name, stepType: step.type })

      try {
        const { inputTokens, outputTokens } = await executeStep(step, ctx, handle.path, providerContext)
        completeWaveStep(db, waveStepId, true, inputTokens, outputTokens)
        win.webContents.send(IPC_CHANNELS.RUN_STEP_COMPLETED, {
          runId,
          stepName: step.name,
          success: true
        })
      } catch (err) {
        completeWaveStep(db, waveStepId, false, null, null)
        win.webContents.send(IPC_CHANNELS.RUN_STEP_COMPLETED, {
          runId,
          stepName: step.name,
          success: false
        })
        throw err
      }
    }

    // 6. Mark success
    db.prepare(`UPDATE runs SET status = 'success', completed_at = ? WHERE id = ?`).run(
      Date.now(),
      runId
    )

    // Auto-clear any quests whose linked runs are all successful
    checkAndAutoClearQuestsForRun(db, runId)

    // Run recommendation engine post-wave (non-fatal)
    try {
      const pipeline = ctx.config.pipelines[ctx.pipelineName]
      if (pipeline != null) {
        const recentSteps = getRecentWaveStepsForProject(db, ctx.projectId)
        const recs = getRecommendations(recentSteps, pipeline)
        for (const rec of recs) {
          insertRecommendationIfNew(db, ctx.projectId, rec)
        }
        if (recs.length > 0) {
          win.webContents.send(IPC_CHANNELS.RECOMMENDATIONS_READY, { projectId: ctx.projectId })
        }
      }
    } catch {
      // Non-fatal
    }

    // Generate mastery challenge from the run's git diff (non-fatal, fire-and-forget)
    void generateChallenge(ctx.projectPath, ctx.globalDb, ctx.projectId, runId).then(
      (challengeId) => {
        if (challengeId != null) {
          win.webContents.send(IPC_CHANNELS.MASTERY_CHALLENGE_READY, { challengeId })
        }
      }
    )

    // 7. Write branch output (non-fatal)
    let branchUrl: string | null = null
    let prUrl: string | null = null
    try {
      const outputResult = await writeBranchOutput({
        db,
        projectPath: ctx.projectPath,
        runId,
        worktreePath: handle.path,
        branchName: handle.branch,
        config,
        taskTitle: taskRow?.title ?? ''
      })
      branchUrl = outputResult.branchUrl
      prUrl = outputResult.prUrl
    } catch {
      // Non-fatal — the run itself succeeded even if branch output fails
    }

    win.webContents.send(IPC_CHANNELS.RUN_COMPLETED, { runId, branchUrl, prUrl })

    // 8. Cleanup worktree
    await handle.cleanup()
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    db.prepare(
      `UPDATE runs SET status = 'failed', error = ?, completed_at = ? WHERE id = ?`
    ).run(error, Date.now(), runId)
    win.webContents.send(IPC_CHANNELS.RUN_FAILED, { runId, error })

    if (handle) {
      await handle.cleanup().catch(() => {
        // Suppress cleanup errors — the run is already marked failed
      })
    }
  }
}

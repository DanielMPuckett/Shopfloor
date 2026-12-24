import { spawn } from 'child_process'
import { createInterface } from 'readline'
import { readFile, mkdir } from 'fs/promises'
import { join } from 'path'
import type Database from 'better-sqlite3'
import type { BrowserWindow } from 'electron'
import type {
  ShopfloorConfig,
  PipelineStep,
  InvokeModelStep,
  RunShellStep,
  RunTestsStep,
  HumanGateStep,
  IfGradeBelowStep,
  CustomStep
} from '../../shared/pipeline-types'
import { IPC_CHANNELS, type AgentMessage } from '../../shared/ipc-types'
import type { RunContext as ProviderRunContext } from '../../shared/provider-types'
import { createWorktree } from '../worktree/manager'
import { providerRegistry } from '../providers/registry'
import { writeBranchOutput } from '../output/branch-output'
import { GithubOutputError } from '../integrations/github'
import { startWaveStep, completeWaveStep, blockWaveStep, getRecentWaveStepsForProject } from '../game/wave-service'
import { checkAndAutoClearQuestsForRun } from '../game/quest-service'
import { generateChallenge } from '../game/critic-agent'
import { getRecommendations, insertRecommendationIfNew } from '../game/recommendation-engine'
import { buildTranscript, gradeRun, saveGradeResults, isGradeBelow } from '../game/grading-engine'
import { getTaskImages } from '../tasks/task-images'
import { saveStepOutputImages } from '../game/step-output-images'
import {
  recordRunCompleted,
  recordAutoGrade,
  shouldAutoTrigger,
  dispatchTriggerActions
} from '../game/trigger-orchestrator'
import { runToolLoop, type McpTool } from '../mcp/tool-loop'

// Providers whose own CLI/SDK already loops on tool calls internally, so an
// attached step's tools are wired into their native mechanism rather than
// the generic runToolLoop (see executeStep's invoke-model branch).
const NATIVE_TOOL_CALLING_PROVIDERS = new Set(['anthropic', 'codex', 'cursor'])

// ---------------------------------------------------------------------------
// Human-gate — pending decisions
// ---------------------------------------------------------------------------

type GateDecision = 'approve' | 'reject'

const pendingGates = new Map<string, (decision: GateDecision) => void>()

function inferImageMediaType(filename: string): string {
  const ext = filename.slice(filename.lastIndexOf('.') + 1).toLowerCase()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    default:
      return 'image/png'
  }
}

function gateKey(runId: string, stepName: string): string {
  return `${runId}:${stepName}`
}

/**
 * Called from the `run:resolve-gate` IPC handler when the developer approves
 * or rejects a pending human-gate step. Resolves the Promise the runner is
 * awaiting inside the `human-gate` branch of executeStep(). Returns false if
 * no gate is currently pending for that run/step (e.g. a stale/duplicate call).
 */
export function resolveGate(runId: string, stepName: string, decision: GateDecision): boolean {
  const key = gateKey(runId, stepName)
  const resolve = pendingGates.get(key)
  if (resolve == null) return false
  pendingGates.delete(key)
  resolve(decision)
  return true
}

// ---------------------------------------------------------------------------
// MCP tool registry for invoke-model steps' `mcp_servers` field.
//
// No real MCP transport exists yet (spawning a Playwright MCP server, etc.) —
// that's later wiring. This registry is how tests (and eventually real
// wiring) make a tool available by name for the runner to execute against.
// ---------------------------------------------------------------------------

const mcpTools = new Map<string, McpTool>()

export function registerMcpTool(tool: McpTool): void {
  mcpTools.set(tool.name, tool)
}

export function clearMcpTools(): void {
  mcpTools.clear()
}

// ---------------------------------------------------------------------------
// Custom step — declared `outputs`, captured from a per-run scratch file and
// kept available for later steps in the pipeline to reference. Extends the
// same "return value from executeStep()" idea invoke-model uses for tokens,
// via an adjacent per-step-output store rather than a second step-result
// channel threaded through executeStep()'s return type.
// ---------------------------------------------------------------------------

const stepOutputs = new Map<string, Record<string, unknown>>()

export function getStepOutput(runId: string, stepName: string): Record<string, unknown> | undefined {
  return stepOutputs.get(`${runId}:${stepName}`)
}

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
  projectPath: string,
  runId: string,
  stepName: string,
  role: AgentMessage['role'],
  type: AgentMessage['type'],
  content: string,
  rawImages?: Array<{ name: string; dataUrl: string }>
): AgentMessage {
  const id = crypto.randomUUID()
  const timestamp = Date.now()
  const images =
    rawImages != null && rawImages.length > 0
      ? saveStepOutputImages(projectPath, runId, id, rawImages)
      : undefined
  db.prepare(
    `INSERT INTO agent_messages (id, run_id, step_name, role, type, content, timestamp, images)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, runId, stepName, role, type, content, timestamp, images != null ? JSON.stringify(images) : null)
  return { id, runId, stepName, role, type, content, timestamp, images }
}

// ---------------------------------------------------------------------------
// Step executor
// ---------------------------------------------------------------------------

async function executeStep(
  step: PipelineStep,
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext,
  waveStepId: string
): Promise<{ inputTokens: number | null; outputTokens: number | null }> {
  const { db, win, runId, projectPath } = ctx

  if (step.type === 'invoke-model') {
    const invokeStep = step as InvokeModelStep
    const [providerName] = (invokeStep.model ?? 'ollama').split('/')
    const provider = providerRegistry.get(providerName)
    if (!provider) throw new Error(`Provider "${providerName}" not found`)

    let inputTokens: number | null = null
    let outputTokens: number | null = null

    const rawStream = provider.execute(invokeStep, providerContext)
    const hasAttachedTools = invokeStep.mcp_servers != null && invokeStep.mcp_servers.length > 0
    // Providers with native tool-calling support (the Claude Agent SDK's own
    // loop for Anthropic; the Codex/Cursor CLIs' own agentic loops) execute
    // attached tools themselves and already emit tool-call/tool-result
    // messages directly — wrapping their stream here would double-dispatch.
    const stream =
      hasAttachedTools && !NATIVE_TOOL_CALLING_PROVIDERS.has(providerName) ? runToolLoop(rawStream, mcpTools) : rawStream

    try {
      for await (const agentMsg of stream) {
        if (agentMsg.inputTokens != null) inputTokens = agentMsg.inputTokens
        if (agentMsg.outputTokens != null) outputTokens = agentMsg.outputTokens
        const dbType: AgentMessage['type'] =
          agentMsg.type === 'token' ||
          agentMsg.type === 'error' ||
          agentMsg.type === 'tool-call' ||
          agentMsg.type === 'tool-result'
            ? agentMsg.type
            : 'info'
        const role: AgentMessage['role'] =
          agentMsg.type === 'error' ? 'system' : agentMsg.type === 'tool-result' ? 'tool' : 'assistant'
        const msg = insertMessage(db, projectPath, runId, step.name, role, dbType, agentMsg.content, agentMsg.images)
        win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
      }
    } catch (err) {
      if (!step.continue_on_error) throw err
      const msg = insertMessage(
        db,
        projectPath,
        runId,
        step.name,
        'system',
        'error',
        (err as Error).message
      )
      win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
    }

    return { inputTokens, outputTokens }
  } else if (step.type === 'human-gate') {
    const gateStep = step as HumanGateStep
    blockWaveStep(db, waveStepId)
    win.webContents.send(IPC_CHANNELS.RUN_GATE_PENDING, {
      runId,
      stepName: step.name,
      prompt: gateStep.prompt,
      approveLabel: gateStep.approve_label,
      rejectLabel: gateStep.reject_label
    })

    const decision = await new Promise<GateDecision>((resolve) => {
      pendingGates.set(gateKey(runId, step.name), resolve)
    })

    const msg = insertMessage(
      db,
      projectPath,
      runId,
      step.name,
      'system',
      'info',
      `Human gate ${decision === 'approve' ? 'approved' : 'rejected'}`
    )
    win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)

    if (decision === 'reject' && !step.continue_on_error) {
      throw new Error(`Human gate "${step.name}" was rejected`)
    }

    return { inputTokens: null, outputTokens: null }
  } else if (step.type === 'if-grade-below') {
    const ifStep = step as IfGradeBelowStep
    const transcript = buildTranscript(db, runId)
    const gradingModel = ctx.config.pipelines[ctx.pipelineName]?.steps.find(
      (s) => s.type === 'invoke-model'
    ) as { model?: string } | undefined

    let branchName: string | undefined
    if (gradingModel?.model != null) {
      const [grade] = await gradeRun(transcript, [ifStep.dimension], gradingModel.model)
      branchName = grade != null && isGradeBelow(grade.grade, ifStep.threshold)
        ? ifStep.then_pipeline
        : ifStep.else_pipeline
    }

    if (branchName != null) {
      const branchPipeline = ctx.config.pipelines[branchName]
      if (branchPipeline != null) {
        await runSteps(branchPipeline.steps, ctx, worktreePath, providerContext)
      }
    }

    return { inputTokens: null, outputTokens: null }
  } else if (step.type === 'custom') {
    const customStep = step as CustomStep
    const outputsPath = join(worktreePath, '.shopfloor-step-outputs', `${step.name}.json`)

    const env: Record<string, string> = { ...process.env } as Record<string, string>
    for (const inputName of customStep.inputs ?? []) {
      const value = process.env[inputName]
      if (value != null) env[inputName.toUpperCase()] = value
    }
    if (customStep.outputs != null && customStep.outputs.length > 0) {
      env.SHOPFLOOR_OUTPUTS_PATH = outputsPath
      await mkdir(join(worktreePath, '.shopfloor-step-outputs'), { recursive: true })
    }

    await new Promise<void>((resolve, reject) => {
      const child = spawn(customStep.exec, [], { shell: true, cwd: worktreePath, env })

      let timedOut = false
      const timer =
        customStep.timeout != null
          ? setTimeout(() => {
              timedOut = true
              // child.kill() alone doesn't reliably stop the process tree on
              // Windows when shell:true spawns it via cmd.exe — the shell
              // dies but the actual grandchild process can keep running.
              if (process.platform === 'win32' && child.pid != null) {
                spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'])
              } else {
                child.kill()
              }
            }, customStep.timeout * 1000)
          : null

      if (child.stdout) {
        const rlOut = createInterface({ input: child.stdout })
        rlOut.on('line', (line) => {
          const msg = insertMessage(db, projectPath, runId, step.name, 'tool', 'shell-stdout', line)
          win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
        })
      }

      if (child.stderr) {
        const rlErr = createInterface({ input: child.stderr })
        rlErr.on('line', (line) => {
          const msg = insertMessage(db, projectPath, runId, step.name, 'tool', 'shell-stderr', line)
          win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
        })
      }

      child.on('close', (code) => {
        if (timer) clearTimeout(timer)
        if (timedOut) {
          reject(new Error(`Custom step "${step.name}" timed out after ${customStep.timeout}s`))
        } else if (code !== 0 && !step.continue_on_error) {
          reject(new Error(`Custom step "${customStep.exec}" exited with code ${code}`))
        } else {
          resolve()
        }
      })

      child.on('error', (err) => {
        if (timer) clearTimeout(timer)
        if (!step.continue_on_error) {
          reject(err)
        } else {
          resolve()
        }
      })
    })

    if (customStep.outputs != null && customStep.outputs.length > 0) {
      try {
        const raw = await readFile(outputsPath, 'utf8')
        const outputs = JSON.parse(raw) as Record<string, unknown>
        stepOutputs.set(`${runId}:${step.name}`, outputs)
      } catch {
        // No outputs file written — leave stepOutputs unset for this step
      }
    }

    return { inputTokens: null, outputTokens: null }
  } else if (step.type === 'run-shell' || step.type === 'run-tests') {
    const command: string =
      step.type === 'run-tests' ? ((step as RunTestsStep).command ?? 'pnpm test') : (step as RunShellStep).command

    await new Promise<void>((resolve, reject) => {
      const child = spawn(command, [], { shell: true, cwd: worktreePath })

      if (child.stdout) {
        const rlOut = createInterface({ input: child.stdout })
        rlOut.on('line', (line) => {
          const msg = insertMessage(db, projectPath, runId, step.name, 'tool', 'shell-stdout', line)
          win.webContents.send(IPC_CHANNELS.RUN_MESSAGE, msg)
        })
      }

      if (child.stderr) {
        const rlErr = createInterface({ input: child.stderr })
        rlErr.on('line', (line) => {
          const msg = insertMessage(db, projectPath, runId, step.name, 'tool', 'shell-stderr', line)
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
      projectPath,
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

// Runs a sequence of steps, tracking each as its own wave step and emitting
// the same IPC events whether this is the top-level pipeline or a branch
// pipeline an `if-grade-below` step routed into.
async function runSteps(
  steps: PipelineStep[],
  ctx: PipelineContext,
  worktreePath: string,
  providerContext: ProviderRunContext
): Promise<void> {
  const { db, win, runId } = ctx
  for (const step of steps) {
    const waveStepId = startWaveStep(db, runId, step.name, step.type)
    win.webContents.send(IPC_CHANNELS.RUN_STEP_STARTED, { runId, stepName: step.name, stepType: step.type })

    try {
      const { inputTokens, outputTokens } = await executeStep(step, ctx, worktreePath, providerContext, waveStepId)
      completeWaveStep(db, waveStepId, true, inputTokens, outputTokens)
      win.webContents.send(IPC_CHANNELS.RUN_STEP_COMPLETED, {
        runId,
        stepName: step.name,
        success: true,
        inputTokens,
        outputTokens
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
}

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
      .prepare('SELECT title, description, source_issue_number FROM tasks WHERE id = ?')
      .get(ctx.taskId) as { title: string; description: string | null; source_issue_number: number | null } | undefined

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

    const taskImages = getTaskImages(db, ctx.taskId)
    const images = (
      await Promise.all(
        taskImages.map(async (img) => {
          try {
            const data = await readFile(img.filePath)
            return { name: img.filename, mediaType: inferImageMediaType(img.filename), base64Data: data.toString('base64') }
          } catch {
            // Non-fatal — a missing/unreadable attachment just drops from context.
            return null
          }
        })
      )
    ).filter((img): img is NonNullable<typeof img> => img != null)

    const mcpServerDefinitions = config.mcp_servers

    const providerContext: ProviderRunContext = {
      taskTitle: taskRow?.title ?? '',
      taskDescription: taskRow?.description ?? '',
      runId,
      worktreePath: handle.path,
      portEnv,
      ...(images.length > 0 ? { images } : {}),
      ...(mcpTools.size > 0 ? { mcpTools } : {}),
      ...(mcpServerDefinitions != null && Object.keys(mcpServerDefinitions).length > 0 ? { mcpServerDefinitions } : {})
    }

    const pipeline = config.pipelines[pipelineName]
    if (pipeline == null) throw new Error(`Pipeline "${pipelineName}" not found in config`)

    // 5. Execute each step sequentially
    await runSteps(pipeline.steps, ctx, handle.path, providerContext)

    // 6. Mark success
    db.prepare(`UPDATE runs SET status = 'success', completed_at = ? WHERE id = ?`).run(
      Date.now(),
      runId
    )

    // Auto-clear any quests whose linked runs are all successful
    checkAndAutoClearQuestsForRun(db, runId)

    // Evaluate the automatic trigger orchestrator (non-fatal)
    try {
      await maybeRunAutomaticGrading(ctx)
    } catch {
      // Non-fatal — the run itself already succeeded
    }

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
    const criticModel = ctx.config.pipelines[ctx.pipelineName]?.steps.find(
      (s) => s.type === 'invoke-model'
    ) as { model?: string } | undefined
    void generateChallenge(
      ctx.projectPath,
      ctx.globalDb,
      ctx.projectId,
      runId,
      criticModel?.model
    ).then(
      (challengeId) => {
        if (challengeId != null) {
          win.webContents.send(IPC_CHANNELS.MASTERY_CHALLENGE_READY, { challengeId })
        }
      }
    )

    // 7. Write branch output (non-fatal to the run, but a GitHub-specific
    // failure in 'pr' mode is surfaced distinctly rather than swallowed, so
    // the developer sees an actionable error instead of a silent fallback).
    let branchUrl: string | null = null
    let prUrl: string | null = null
    let outputError: { message: string; reason: string } | null = null
    try {
      const outputResult = await writeBranchOutput({
        db,
        projectPath: ctx.projectPath,
        runId,
        worktreePath: handle.path,
        branchName: handle.branch,
        config,
        taskTitle: taskRow?.title ?? '',
        sourceIssueNumber: taskRow?.source_issue_number ?? null
      })
      branchUrl = outputResult.branchUrl
      prUrl = outputResult.prUrl
    } catch (err) {
      if (err instanceof GithubOutputError) {
        outputError = { message: err.message, reason: err.reason }
      }
      // Non-GitHub branch-output failures remain non-fatal to the run.
    }

    win.webContents.send(IPC_CHANNELS.RUN_COMPLETED, { runId, branchUrl, prUrl, outputError })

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

// Re-queues a task through the same path runs:submit uses — shared by the IPC
// handler and the trigger orchestrator's `retry_task` action.
export async function submitRun(params: {
  db: Database.Database
  globalDb: Database.Database
  win: BrowserWindow
  projectId: string
  projectPath: string
  taskId: string
  config: ShopfloorConfig
  pipelineName: string
}): Promise<{ runId: string }> {
  const runId = crypto.randomUUID()
  params.db.prepare("INSERT INTO runs (id, task_id, status) VALUES (?, ?, 'pending')").run(runId, params.taskId)
  void executePipeline({
    db: params.db,
    globalDb: params.globalDb,
    win: params.win,
    projectId: params.projectId,
    projectPath: params.projectPath,
    taskId: params.taskId,
    runId,
    config: params.config,
    pipelineName: params.pipelineName
  })
  return { runId }
}

// Evaluates the automatic (non-manual) trigger orchestrator after a
// successful run and, if due, grades the run and dispatches each triggered
// dimension's on_trigger actions. Non-fatal — the run itself already
// succeeded regardless of what happens here.
async function maybeRunAutomaticGrading(ctx: PipelineContext): Promise<void> {
  const { db, win, config, projectId, projectPath, runId, taskId } = ctx
  const state = recordRunCompleted(db, projectId)
  const now = Date.now()
  if (!shouldAutoTrigger(config.improvement_loop.triggers, state, now)) return

  const dimensions = config.improvement_loop.dimensions
  const dimensionNames = dimensions.map((d) => d.name)
  const model = config.pipelines[ctx.pipelineName]?.steps.find(
    (s) => s.type === 'invoke-model'
  ) as { model?: string } | undefined
  if (model?.model == null) return

  const transcript = buildTranscript(db, runId)
  const grades = await gradeRun(transcript, dimensionNames, model.model)
  saveGradeResults(db, runId, grades)
  recordAutoGrade(db, projectId, now)

  await dispatchTriggerActions(
    {
      db,
      win,
      projectId,
      projectPath,
      runId,
      taskId,
      model: model.model,
      resubmitRun: (resubmitTaskId, pipelineName) =>
        submitRun({ db, globalDb: ctx.globalDb, win, projectId, projectPath, taskId: resubmitTaskId, config, pipelineName })
    },
    dimensions,
    grades
  )
}

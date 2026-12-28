import { exec } from 'child_process'
import type { Provider, RunContext, AgentMessage } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { spawnPtyAndStream } from './pty-utils'
import { resolveAttachedMcpServers, writeCodexMcpConfig } from './mcp-config-files'
import { readLatestCodexUsage } from './codex-usage'

export class CodexProvider implements Provider {
  readonly name = 'codex'

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const prompt = buildPrompt(step, context)
    const attachedServers = resolveAttachedMcpServers(step.mcp_servers, context.mcpServerDefinitions)
    if (Object.keys(attachedServers).length > 0) {
      await writeCodexMcpConfig(context.worktreePath, attachedServers)
    }
    // Recorded before the PTY session starts so codex-usage's "modified
    // at/after this time" filter can't miss the session log this run just
    // wrote (clock skew aside, the log is always written after this point).
    const startedAtMs = Date.now()
    try {
      yield* spawnPtyAndStream({
        exe: 'codex',
        args: ['--approval-mode', 'full-auto', prompt],
        cwd: context.worktreePath
      })
    } catch (err) {
      throw new ProviderError(
        `Codex CLI failed: ${String(err)}`,
        'codex',
        'Is the Codex CLI installed? Run: npm install -g @openai/codex',
        err
      )
    }

    // M5-05: usage capture, read from Codex's own session log after the PTY
    // session has exited — never scraped from terminal output. A failure to
    // find/parse the log is an explicit "unavailable" state, not a run
    // failure, so this never throws.
    const usage = readLatestCodexUsage(context.worktreePath, startedAtMs)
    if (usage.inputTokens != null || usage.outputTokens != null) {
      const cachedSuffix = usage.cachedInputTokens != null ? `, cached ${usage.cachedInputTokens}` : ''
      yield {
        type: 'tool-result',
        content: `Codex session usage — input ${usage.inputTokens ?? '?'}, output ${usage.outputTokens ?? '?'}${cachedSuffix}`,
        timestamp: Date.now(),
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens
      }
    } else {
      yield {
        type: 'tool-result',
        content: 'Codex session usage unavailable (no session log or token_count event found)',
        timestamp: Date.now()
      }
    }
  }

  async ping(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      exec('codex --version', (err) => resolve(err == null))
    })
  }

  listModels(): string[] {
    return ['codex']
  }
}

function buildPrompt(step: InvokeModelStep, context: RunContext): string {
  return [
    `Task: ${context.taskTitle}`,
    context.taskDescription,
    context.inputText ?? '',
    `Execute step "${step.name}".`,
    step.system_prompt != null ? `\nInstructions: ${step.system_prompt}` : ''
  ]
    .filter((s) => s !== '')
    .join('\n')
}

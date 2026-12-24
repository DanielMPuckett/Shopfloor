import { exec } from 'child_process'
import type { Provider, RunContext, AgentMessage } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { spawnPtyAndStream } from './pty-utils'
import { resolveAttachedMcpServers, writeCodexMcpConfig } from './mcp-config-files'

export class CodexProvider implements Provider {
  readonly name = 'codex'

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const prompt = buildPrompt(step, context)
    const attachedServers = resolveAttachedMcpServers(step.mcp_servers, context.mcpServerDefinitions)
    if (Object.keys(attachedServers).length > 0) {
      await writeCodexMcpConfig(context.worktreePath, attachedServers)
    }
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
    `Execute step "${step.name}".`,
    step.system_prompt != null ? `\nInstructions: ${step.system_prompt}` : ''
  ]
    .filter((s) => s !== '')
    .join('\n')
}

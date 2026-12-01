import { exec } from 'child_process'
import type { Provider, RunContext, AgentMessage } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { spawnPtyAndStream } from './pty-utils'

export class CursorProvider implements Provider {
  readonly name = 'cursor'

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const prompt = buildPrompt(step, context)
    try {
      // Cursor's background agent mode — prompt delivered via stdin
      yield* spawnPtyAndStream({
        exe: 'cursor',
        args: ['--background'],
        cwd: context.worktreePath,
        stdinPayload: prompt
      })
    } catch (err) {
      throw new ProviderError(
        `Cursor CLI failed: ${String(err)}`,
        'cursor',
        'Is Cursor installed? Download from cursor.sh',
        err
      )
    }
  }

  async ping(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      exec('cursor --version', (err) => resolve(err == null))
    })
  }

  listModels(): string[] {
    return ['cursor']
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

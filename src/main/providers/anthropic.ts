import Anthropic from '@anthropic-ai/sdk'
import type { Provider, RunContext, AgentMessage } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import { saveCredential, loadCredential, clearCredential } from './keychain'

// ---------------------------------------------------------------------------
// Known models
// ---------------------------------------------------------------------------

export const ANTHROPIC_MODELS: Record<string, string> = {
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-haiku-5-5': 'Claude Haiku 5.5',
  'claude-sonnet-4-6': 'Claude Sonnet 4.6',
  'claude-haiku-4-6': 'Claude Haiku 4.6'
}

// ---------------------------------------------------------------------------
// Credential helpers (re-exported so IPC handlers can call them)
// ---------------------------------------------------------------------------

export const ANTHROPIC_KEY_NAME = 'shopfloor.anthropic.api_key'

export function saveAnthropicApiKey(apiKey: string): void {
  saveCredential(ANTHROPIC_KEY_NAME, apiKey)
}

export function loadAnthropicApiKey(): string | null {
  return loadCredential(ANTHROPIC_KEY_NAME)
}

export function clearAnthropicApiKey(): void {
  clearCredential(ANTHROPIC_KEY_NAME)
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export class AnthropicProvider implements Provider {
  readonly name = 'anthropic'

  private getClient(): Anthropic {
    const apiKey = loadAnthropicApiKey() ?? process.env['ANTHROPIC_API_KEY']
    if (!apiKey) {
      throw new ProviderError(
        'Anthropic API key not configured',
        'anthropic',
        'Add your Anthropic API key in Settings → Providers → Anthropic'
      )
    }
    return new Anthropic({ apiKey })
  }

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const client = this.getClient()

    const modelId = step.model.startsWith('anthropic/')
      ? step.model.slice('anthropic/'.length)
      : step.model

    const userContent = `Task: ${context.taskTitle}\n${context.taskDescription}\n\nExecute step: ${step.name}`

    try {
      const stream = client.messages.stream({
        model: modelId,
        max_tokens: 8192,
        system: step.system_prompt ?? 'You are a skilled software engineer.',
        messages: [{ role: 'user', content: userContent }]
      })

      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          yield { type: 'token', content: event.delta.text, timestamp: Date.now() }
        }
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err
      const isAuthError =
        err instanceof Anthropic.AuthenticationError ||
        (err instanceof Anthropic.APIError && err.status === 401)
      throw new ProviderError(
        isAuthError ? 'Invalid Anthropic API key' : `Anthropic API error: ${String(err)}`,
        'anthropic',
        isAuthError
          ? 'Check your API key in Settings → Providers → Anthropic'
          : 'Check your network connection and Anthropic status',
        err
      )
    }
  }

  async ping(): Promise<boolean> {
    try {
      const client = this.getClient()
      await client.models.list({ limit: 1 })
      return true
    } catch {
      return false
    }
  }

  listModels(): string[] {
    return Object.keys(ANTHROPIC_MODELS).map((id) => `anthropic/${id}`)
  }
}

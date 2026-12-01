import type { Provider, RunContext, AgentMessage } from '../../shared/provider-types'
import { ProviderError } from '../../shared/provider-types'
import type { InvokeModelStep } from '../../shared/pipeline-types'
import type { ModelMessage, StreamChunk } from './types'

interface OllamaTagsResponse {
  models: Array<{ name: string }>
}

interface OllamaStreamLine {
  message?: { content: string }
  done: boolean
}

export interface OllamaProviderOptions {
  baseUrl?: string
}

export class OllamaProvider implements Provider {
  readonly name = 'ollama'
  private readonly baseUrl: string

  constructor(options: OllamaProviderOptions = {}) {
    this.baseUrl = options.baseUrl ?? 'http://localhost:11434'
  }

  // ---- Provider interface --------------------------------------------------

  async *execute(step: InvokeModelStep, context: RunContext): AsyncIterable<AgentMessage> {
    const messages: ModelMessage[] = [
      { role: 'system', content: step.system_prompt ?? '' },
      {
        role: 'user',
        content: `Task: ${context.taskTitle}\n${context.taskDescription}\n\nExecute step: ${step.name}`
      }
    ]

    try {
      for await (const chunk of this.stream(messages, step.model)) {
        yield {
          type: 'token',
          content: chunk.token,
          timestamp: Date.now()
        }
      }
    } catch (err) {
      throw new ProviderError(
        'Could not connect to Ollama',
        'ollama',
        'Is Ollama running? Start it with: ollama serve',
        err
      )
    }
  }

  // ---- Utility methods (not part of Provider interface) --------------------

  async ping(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/version`)
      return response.ok
    } catch {
      return false
    }
  }

  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/api/tags`)
    if (!response.ok) {
      throw new Error(`Ollama listModels failed: ${response.status} ${response.statusText}`)
    }
    const data = (await response.json()) as OllamaTagsResponse
    return data.models.map((m) => m.name)
  }

  async *stream(messages: ModelMessage[], model: string): AsyncGenerator<StreamChunk> {
    let response: Response
    try {
      response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, stream: true })
      })
    } catch (err) {
      throw new Error(
        `Ollama stream request failed: ${err instanceof Error ? err.message : String(err)}`
      )
    }

    if (!response.ok) {
      throw new Error(`Ollama stream failed: ${response.status} ${response.statusText}`)
    }

    if (!response.body) {
      throw new Error('Ollama stream returned no body')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    try {
      while (true) {
        const { value, done: readerDone } = await reader.read()
        if (readerDone) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        // Keep the last (potentially incomplete) line in the buffer
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed) continue

          let parsed: OllamaStreamLine
          try {
            parsed = JSON.parse(trimmed) as OllamaStreamLine
          } catch {
            throw new Error(`Ollama returned invalid JSON: ${trimmed}`)
          }

          const token = parsed.message?.content ?? ''
          yield { token, done: parsed.done }

          if (parsed.done) return
        }
      }

      // Flush any remaining buffer content
      if (buffer.trim()) {
        let parsed: OllamaStreamLine
        try {
          parsed = JSON.parse(buffer.trim()) as OllamaStreamLine
        } catch {
          throw new Error(`Ollama returned invalid JSON: ${buffer.trim()}`)
        }
        yield { token: parsed.message?.content ?? '', done: parsed.done }
      }
    } finally {
      reader.releaseLock()
    }
  }
}

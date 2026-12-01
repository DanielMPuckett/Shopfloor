import { describe, it, expect, vi, beforeEach } from 'vitest'
import { OllamaProvider } from '../providers/ollama'

// ---------------------------------------------------------------------------
// Helpers for building mock streaming responses
// ---------------------------------------------------------------------------

function makeReadableStream(lines: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(line + '\n'))
      }
      controller.close()
    }
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('OllamaProvider', () => {
  let provider: OllamaProvider

  beforeEach(() => {
    provider = new OllamaProvider({ baseUrl: 'http://localhost:11434' })
    vi.restoreAllMocks()
  })

  // ---- ping ----------------------------------------------------------------

  it('ping() returns true when fetch resolves with 200', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
    expect(await provider.ping()).toBe(true)
  })

  it('ping() returns false when fetch throws a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')))
    expect(await provider.ping()).toBe(false)
  })

  it('ping() returns false when fetch resolves with non-200', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }))
    expect(await provider.ping()).toBe(false)
  })

  // ---- listModels ----------------------------------------------------------

  it('listModels() parses the response correctly', async () => {
    const mockData = {
      models: [{ name: 'llama3' }, { name: 'mistral' }, { name: 'codellama' }]
    }
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockData)
      })
    )
    const models = await provider.listModels()
    expect(models).toEqual(['llama3', 'mistral', 'codellama'])
  })

  it('listModels() throws when response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error'
      })
    )
    await expect(provider.listModels()).rejects.toThrow('500')
  })

  // ---- stream --------------------------------------------------------------

  it('stream() yields tokens from newline-delimited JSON', async () => {
    const lines = [
      JSON.stringify({ message: { content: 'Hello' }, done: false }),
      JSON.stringify({ message: { content: ' world' }, done: false }),
      JSON.stringify({ message: { content: '!' }, done: true })
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: makeReadableStream(lines)
      })
    )

    const chunks: { token: string; done: boolean }[] = []
    for await (const chunk of provider.stream([{ role: 'user', content: 'hi' }], 'llama3')) {
      chunks.push(chunk)
    }

    expect(chunks).toEqual([
      { token: 'Hello', done: false },
      { token: ' world', done: false },
      { token: '!', done: true }
    ])
  })

  it('stream() completes after done: true', async () => {
    const lines = [
      JSON.stringify({ message: { content: 'token1' }, done: false }),
      JSON.stringify({ message: { content: 'token2' }, done: true }),
      // This line should never be yielded
      JSON.stringify({ message: { content: 'token3' }, done: false })
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: makeReadableStream(lines)
      })
    )

    const chunks: { token: string; done: boolean }[] = []
    for await (const chunk of provider.stream([{ role: 'user', content: 'hi' }], 'llama3')) {
      chunks.push(chunk)
    }

    expect(chunks).toHaveLength(2)
    expect(chunks[1].done).toBe(true)
    expect(chunks.map((c) => c.token)).not.toContain('token3')
  })

  it('stream() throws when fetch throws a network error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network failure')))

    const gen = provider.stream([{ role: 'user', content: 'hi' }], 'llama3')
    await expect(gen.next()).rejects.toThrow('Network failure')
  })

  it('stream() throws when response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        body: null
      })
    )

    const gen = provider.stream([{ role: 'user', content: 'hi' }], 'llama3')
    await expect(gen.next()).rejects.toThrow('404')
  })
})

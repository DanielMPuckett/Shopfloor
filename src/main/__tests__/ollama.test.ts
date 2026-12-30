import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockBuildOcrFallbackText = vi.fn()
vi.mock('../ocr/extract-text', () => ({
  buildOcrFallbackText: (...args: unknown[]) => mockBuildOcrFallbackText(...args)
}))

import { OllamaProvider } from '../providers/ollama'
import type { InvokeModelStep } from '@shared/pipeline-types'
import type { RunContext, AgentMessage } from '@shared/provider-types'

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
    mockBuildOcrFallbackText.mockResolvedValue({ text: '', problems: [] })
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
        text: async () => '',
        body: null
      })
    )

    const gen = provider.stream([{ role: 'user', content: 'hi' }], 'llama3')
    await expect(gen.next()).rejects.toThrow('404')
  })

  // ---- execute() — vision payload shape -------------------------------------

  const context: RunContext = {
    taskTitle: 'Title',
    taskDescription: 'Description',
    worktreePath: '/tmp/wt',
    runId: 'r1',
    portEnv: {}
  }

  it('execute() attaches image data when the model supports vision', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: makeReadableStream([JSON.stringify({ message: { content: 'ok' }, done: true })])
    })
    vi.stubGlobal('fetch', fetchMock)

    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llava' }
    const contextWithImage: RunContext = {
      ...context,
      images: [{ name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }]
    }

    for await (const _ of provider.execute(step, contextWithImage)) {
      // drain
    }

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { messages: Array<{ images?: string[] }> }
    expect(body.messages[1].images).toEqual(['ZmFrZS1wbmctYnl0ZXM='])
  })

  it('execute() puts the input from earlier steps in the prompt', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: makeReadableStream([JSON.stringify({ message: { content: 'ok' }, done: true })])
    })
    vi.stubGlobal('fetch', fetchMock)
    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llama3' }
    for await (const _ of provider.execute(step, { ...context, inputText: 'INPUT' })) {
      // drain
    }
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { messages: Array<{ content: string }> }
    expect(body.messages[1].content).toContain('Description\n\nINPUT\n\nExecute step')
  })

  it('execute() omits images when the model does not support vision, even with images attached', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: makeReadableStream([JSON.stringify({ message: { content: 'ok' }, done: true })])
    })
    vi.stubGlobal('fetch', fetchMock)

    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llama3.1:8b' }
    const contextWithImage: RunContext = {
      ...context,
      images: [{ name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }]
    }

    for await (const _ of provider.execute(step, contextWithImage)) {
      // drain
    }

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { messages: Array<{ images?: string[] }> }
    expect(body.messages[1].images).toBeUndefined()
  })

  it('execute() appends OCR text when the model does not support vision but images are attached', async () => {
    mockBuildOcrFallbackText.mockResolvedValue({ text: '[OCR text extracted from attached image "shot.png"]:\nhello world', problems: [] })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: makeReadableStream([JSON.stringify({ message: { content: 'ok' }, done: true })])
    })
    vi.stubGlobal('fetch', fetchMock)

    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llama3.1:8b' }
    const image = { name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }
    const contextWithImage: RunContext = { ...context, images: [image] }

    for await (const _ of provider.execute(step, contextWithImage)) {
      // drain
    }

    expect(mockBuildOcrFallbackText).toHaveBeenCalledWith([image])
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { messages: Array<{ content: string }> }
    expect(body.messages[1].content).toContain('hello world')
  })

  it('execute() tells the person about an unreadable image, and still runs the step', async () => {
    mockBuildOcrFallbackText.mockResolvedValue({ text: '[Attached image "shot.png" could not be read]', problems: ['shot.png is damaged'] })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      body: makeReadableStream([JSON.stringify({ message: { content: 'ok' }, done: true })])
    })
    vi.stubGlobal('fetch', fetchMock)

    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llama3.1:8b' }
    const contextWithImage: RunContext = {
      ...context,
      images: [{ name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }]
    }

    const messages: AgentMessage[] = []
    for await (const message of provider.execute(step, contextWithImage)) messages.push(message)

    expect(messages).toContainEqual(expect.objectContaining({ type: 'error', content: 'shot.png is damaged' }))
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { messages: Array<{ content: string }> }
    expect(body.messages[1].content).toContain('Task: Title')
    expect(body.messages[1].content).toContain('could not be read')
  })

  // ---- execute() — tool-calling capability gating ---------------------------

  it('execute() rejects attaching MCP tools to a non-tool-calling-capable model with a clear error', async () => {
    const chats = stubOllama(['completion', 'vision'], [])
    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llava', mcp_servers: ['echo'] }

    await expect(async () => {
      for await (const _ of provider.execute(step, context)) {
        // drain
      }
    }).rejects.toThrow(/does not support tool calling/)
    expect(chats).toHaveLength(0)
  })

  /** Answers `/api/show` with the capabilities, and each chat request with the next answer. */
  function stubOllama(capabilities: string[] | undefined, answers: object[]) {
    const chats: Array<{ messages: object[]; format?: object; tools?: Array<{ function: { name: string } }> }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { body: string }) => {
        if (url.endsWith('/api/show')) return { ok: true, json: async () => ({ capabilities }) }
        chats.push(JSON.parse(init.body))
        const message = answers[chats.length - 1]
        return {
          ok: true,
          body: makeReadableStream([JSON.stringify({ message, done: true, prompt_eval_count: 10, eval_count: 2 })])
        }
      })
    )
    return chats
  }

  async function collect(step: InvokeModelStep, ctx: RunContext): Promise<AgentMessage[]> {
    const out: AgentMessage[] = []
    for await (const msg of provider.execute(step, ctx)) out.push(msg)
    return out
  }

  const callTo = (name: string, args: object) => ({ content: '', tool_calls: [{ function: { name, arguments: args } }] })

  it('describes each attached tool, runs the calls, and sends the results back until the model answers', async () => {
    const inputSchema = { type: 'object' as const, properties: { text: { type: 'string', description: 'Text' } }, required: ['text'] }
    const call = vi.fn(async () => ({ content: 'echoed' }))
    const mcpTools = new Map([['echo', { name: 'echo', description: 'Repeats the text', inputSchema, call }]])
    const chats = stubOllama(['completion', 'tools'], [callTo('echo', { text: 'hi' }), { content: 'done' }])

    const out = await collect(
      { type: 'invoke-model', name: 'agent', model: 'ollama/any-model', mcp_servers: ['echo'] },
      { ...context, mcpTools }
    )

    expect(chats[0].tools).toEqual([
      { type: 'function', function: { name: 'echo', description: 'Repeats the text', parameters: inputSchema } }
    ])
    expect(call).toHaveBeenCalledWith({ text: 'hi' })
    expect(chats[1].messages.slice(-2)).toEqual([
      { role: 'assistant', content: '', tool_calls: [{ function: { name: 'echo', arguments: { text: 'hi' } } }] },
      { role: 'tool', tool_name: 'echo', content: 'echoed' }
    ])
    const [toolCall, toolResult] = out.filter((m) => m.type !== 'token')
    expect(JSON.parse(toolCall.content)).toMatchObject({ name: 'echo', args: { text: 'hi' } })
    expect(JSON.parse(toolResult.content)).toMatchObject({ name: 'echo', content: 'echoed' })
    // The usage is the sum over both requests.
    expect(out.at(-1)).toMatchObject({ content: 'done', inputTokens: 20, outputTokens: 4 })
  })

  it('asks for data after the work, held to its format', async () => {
    const mcpTools = new Map([['echo', { name: 'echo', call: async () => ({ content: 'echoed' }) }]])
    const chats = stubOllama(['tools'], [callTo('echo', {}), { content: '' }, { content: '{"finding":[]}' }])
    const schema = { type: 'object' }
    const out = await collect(
      { type: 'invoke-model', name: 'agent', model: 'ollama/any-model' },
      { ...context, canEdit: true, mcpTools, endWith: { question: 'Which findings?', schema } }
    )
    expect(chats.map((c) => c.format)).toEqual([undefined, undefined, schema])
    expect(chats[2]).toMatchObject({ think: false })
    expect(chats[2].tools).toBeUndefined()
    expect(chats[2].messages.at(-1)).toEqual({ role: 'user', content: 'Which findings?' })
    expect(out.at(-1)).toMatchObject({ content: '\n\n```json\n{"finding":[]}\n```', inputTokens: 30, outputTokens: 6 })
  })

  it('tells the model when a tool fails or does not exist, and goes on', async () => {
    const call = async (): Promise<never> => {
      throw new Error('broken')
    }
    const mcpTools = new Map([['echo', { name: 'echo', call }]])
    const chats = stubOllama(['tools'], [callTo('echo', {}), callTo('nope', {}), { content: 'done' }])

    await collect({ type: 'invoke-model', name: 'agent', model: 'ollama/m', mcp_servers: ['echo'] }, { ...context, mcpTools })

    expect(chats[1].messages.at(-1)).toMatchObject({ role: 'tool', content: 'Error: broken' })
    expect(chats[2].messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('no tool named "nope"') })
  })

  it('stops a model that never stops calling tools', async () => {
    stubOllama(['tools'], Array.from({ length: 200 }, () => callTo('list_files', {})))
    await expect(
      collect({ type: 'invoke-model', name: 'agent', model: 'ollama/m' }, { ...context, canEdit: true })
    ).rejects.toThrow(/still calling tools/)
  })

  it('offers file tools only to a step that may edit', async () => {
    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/m' }
    const editing = stubOllama(['tools'], [{ content: 'ok' }])
    await collect(step, { ...context, canEdit: true })
    expect(editing[0].tools?.map((t) => t.function.name)).toEqual(['list_files', 'read_file', 'write_file', 'edit_file'])

    const answering = stubOllama(['tools'], [{ content: 'ok' }])
    await collect(step, context)
    expect(answering[0].tools).toBeUndefined()
  })

  it('says that Ollama is not running, and does not blame the model', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')))
    const out: AgentMessage[] = []
    await expect(async () => {
      const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/m' }
      for await (const msg of provider.execute(step, { ...context, canEdit: true })) out.push(msg)
    }).rejects.toThrow(/Ollama request failed/)
    expect(out).toEqual([])
  })

  it("says so when the model can't use tools, and still answers", async () => {
    const chats = stubOllama(['completion'], [{ content: 'ok' }])
    const out = await collect({ type: 'invoke-model', name: 'agent', model: 'ollama/m' }, { ...context, canEdit: true })
    expect(out[0]).toMatchObject({ type: 'error', content: expect.stringContaining("can't change files") })
    expect(chats[0].tools).toBeUndefined()
  })

  describe('a model that did not do the work', () => {
    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/m' }
    const reply = (chat: object): void => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) =>
          url.endsWith('/api/show') ? { ok: true, json: async () => ({ capabilities: ['tools'] }) } : chat
        )
      )
    }
    const run = (): Promise<AgentMessage[]> => collect(step, { ...context, canEdit: true })

    it('makes Ollama say when the conversation no longer fits', async () => {
      const chats = stubOllama(['tools'], [{ content: 'ok' }])
      await run()
      expect(chats[0]).toMatchObject({ truncate: false, shift: false })
    })

    it('fails when the answer was cut off', async () => {
      reply({
        ok: true,
        body: makeReadableStream([JSON.stringify({ message: { content: 'I will' }, done: true, done_reason: 'length' })])
      })
      await expect(run()).rejects.toThrow(/ran out of context/)
    })

    it.each(['the input length exceeds the context length', 'the request exceeds the available context size'])(
      'fails when Ollama refuses the conversation: %s',
      async (error) => {
        reply({ ok: false, status: 400, statusText: 'Bad Request', text: async () => JSON.stringify({ error }) })
        await expect(run()).rejects.toThrow(/ran out of context/)
      }
    )

    it('asks once more after an empty answer', async () => {
      const chats = stubOllama(['tools'], [{ content: '' }, { content: 'Done' }])
      expect((await run()).map((message) => message.content).join('')).toBe('Done')
      expect(chats).toHaveLength(2)
      expect(JSON.stringify(chats[1])).toContain('You gave no answer')
    })

    it('has the model write a tool call again that Ollama can’t read, and never takes that for the end', async () => {
      const broken = { ok: true, body: () => makeReadableStream([JSON.stringify({ message: { content: 'I will ' }, done: false }), JSON.stringify({ error: 'invalid character in arguments' })]) }
      const sent: string[] = []
      const answerWith = (good: boolean): void => {
        sent.length = 0
        vi.stubGlobal(
          'fetch',
          vi.fn(async (url: string, init: { body: string }) => {
            if (url.endsWith('/api/show')) return { ok: true, json: async () => ({ capabilities: ['tools'] }) }
            sent.push(init.body)
            return good && sent.length > 1 ? { ok: true, body: makeReadableStream([JSON.stringify({ message: { content: 'Done' }, done: true })]) } : { ok: true, body: broken.body() }
          })
        )
      }
      answerWith(true)
      expect((await run()).map((message) => message.content).join('')).toBe('I will Done')
      expect(sent[1]).toContain('could not be read: invalid character in arguments')
      answerWith(false)
      await expect(run()).rejects.toThrow(/invalid character in arguments/)
      expect(sent).toHaveLength(4)
    })

    it('has it choose again when it calls a tool that Ollama doesn’t know', async () => {
      const sent: Array<{ body: string; dispatcher?: unknown }> = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: { body: string; dispatcher?: unknown }) => {
          if (url.endsWith('/api/show')) return { ok: true, json: async () => ({ capabilities: ['tools'] }) }
          sent.push(init)
          if (sent.length === 1) return { ok: false, status: 500, statusText: 'Error', text: async () => JSON.stringify({ error: "tool 'add_to_notes' not found" }) }
          return { ok: true, body: makeReadableStream([JSON.stringify({ message: { content: 'Done' }, done: true })]) }
        })
      )
      expect((await run()).map((message) => message.content).join('')).toBe('Done')
      expect(sent[1].body).toMatch(/could not be read: tool 'add_to_notes' not found.*Your tools: .*edit_file/)
      // Or fetch would give up on a slow computer after five minutes
      expect(sent[0].dispatcher).toBeDefined()
    })

    it('fails on a second empty answer, but not after the model used its tools', async () => {
      stubOllama(['tools'], [{ content: '' }, { content: '' }])
      await expect(run()).rejects.toThrow(/empty answer/)
      stubOllama(['tools'], [callTo('write_file', {}), { content: '' }])
      await expect(run()).resolves.toBeDefined()
    })
  })
})

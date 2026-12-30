import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { InvokeModelStep } from '@shared/pipeline-types'
import type { RunContext, AgentMessage, McpTool } from '@shared/provider-types'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { join } from 'path'

// Mock the keychain layer so these tests don't depend on Electron's
// safeStorage or real disk I/O.
const store = new Map<string, string>()
vi.mock('../providers/keychain', () => ({
  saveCredential: vi.fn((key: string, value: string) => { store.set(key, value) }),
  loadCredential: vi.fn((key: string) => store.get(key) ?? null),
  clearCredential: vi.fn((key: string) => { store.delete(key) })
}))

let signIn: 'subscription' | 'api_key' | undefined
vi.mock('../providers/global-config', () => ({
  readProvidersConfig: () => ({ anthropic: { sign_in: signIn } })
}))

const mockBuildOcrFallbackText = vi.fn()
vi.mock('../ocr/extract-text', () => ({
  buildOcrFallbackText: (...args: unknown[]) => mockBuildOcrFallbackText(...args)
}))

const mockQuery = vi.fn()
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  tool: (name: string, description: string, inputSchema: unknown, handler: unknown) => ({
    name,
    description,
    inputSchema,
    handler
  }),
  createSdkMcpServer: (options: { name: string; version: string; tools: unknown[] }) => ({
    type: 'sdk',
    name: options.name,
    instance: options
  })
}))

import {
  AnthropicProvider,
  saveAnthropicApiKey,
  clearAnthropicApiKey,
  unpackedPath
} from '../providers/anthropic'

async function* messages(events: unknown[]): AsyncGenerator<unknown> {
  for (const event of events) yield event
}

const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'anthropic/claude-sonnet-5-5' }
const context: RunContext = {
  taskTitle: 'Title',
  taskDescription: 'Description',
  worktreePath: '/tmp/wt',
  runId: 'r1',
  portEnv: {}
}

describe('AnthropicProvider', () => {
  beforeEach(() => {
    store.clear()
    signIn = undefined
    mockQuery.mockReset()
    mockBuildOcrFallbackText.mockReset()
    mockBuildOcrFallbackText.mockResolvedValue({ text: '[OCR text extracted from attached image "shot.png"]:\nhello world', problems: [] })
    delete process.env['ANTHROPIC_API_KEY']
  })

  it('execute() yields token messages for text content blocks', async () => {
    mockQuery.mockReturnValue(
      messages([
        { type: 'assistant', message: { content: [{ type: 'text', text: 'hello' }] } },
        { type: 'result', subtype: 'success' }
      ])
    )

    const provider = new AnthropicProvider()
    const out: AgentMessage[] = []
    for await (const msg of provider.execute(step, context)) out.push(msg)

    expect(out).toEqual([{ type: 'token', content: 'hello', timestamp: expect.any(Number) }])
  })

  it('execute() surfaces tool_use blocks as tool-call messages in the shared transcript shape', async () => {
    mockQuery.mockReturnValue(
      messages([
        {
          type: 'assistant',
          message: { content: [{ type: 'tool_use', id: 'call_1', name: 'Bash', input: { command: 'ls' } }] }
        },
        { type: 'result', subtype: 'success' }
      ])
    )

    const provider = new AnthropicProvider()
    const out: AgentMessage[] = []
    for await (const msg of provider.execute(step, context)) out.push(msg)

    expect(out[0].type).toBe('tool-call')
    expect(JSON.parse(out[0].content)).toEqual({ id: 'call_1', name: 'Bash', args: { command: 'ls' } })
  })

  it('execute() reports non-null token usage from the final result event', async () => {
    mockQuery.mockReturnValue(
      messages([
        { type: 'assistant', message: { content: [{ type: 'text', text: 'hello' }] } },
        { type: 'result', subtype: 'success', usage: { input_tokens: 123, output_tokens: 45 } }
      ])
    )

    const provider = new AnthropicProvider()
    const out: AgentMessage[] = []
    for await (const msg of provider.execute(step, context)) out.push(msg)

    const usageMessage = out.find((m) => m.inputTokens != null || m.outputTokens != null)
    expect(usageMessage).toBeDefined()
    expect(usageMessage?.inputTokens).toBe(123)
    expect(usageMessage?.outputTokens).toBe(45)
  })

  it('execute() does not fabricate usage when the result event carries none', async () => {
    mockQuery.mockReturnValue(
      messages([
        { type: 'assistant', message: { content: [{ type: 'text', text: 'hello' }] } },
        { type: 'result', subtype: 'success' }
      ])
    )

    const provider = new AnthropicProvider()
    const out: AgentMessage[] = []
    for await (const msg of provider.execute(step, context)) out.push(msg)

    expect(out.every((m) => m.inputTokens == null && m.outputTokens == null)).toBe(true)
  })

  it('execute() throws a ProviderError when the run does not succeed', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'error_max_turns' }]))

    const provider = new AnthropicProvider()
    await expect(async () => {
      for await (const _ of provider.execute(step, context)) {
        // drain
      }
    }).rejects.toThrow(/did not complete successfully/)
  })

  it('execute() puts the input from earlier steps in the prompt', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))
    for await (const _ of new AnthropicProvider().execute(step, { ...context, inputText: 'INPUT' })) {
      // drain
    }
    expect((mockQuery.mock.calls[0][0] as { prompt: string }).prompt).toContain('Description\n\nINPUT\n\nExecute step')
  })

  it("execute() adds a configured key to the computer's own environment, and keeps the rest of it", async () => {
    await saveAnthropicApiKey('sk-test-123')
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))

    const provider = new AnthropicProvider()
    for await (const _ of provider.execute(step, context)) {
      // drain
    }

    expect(mockQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({ env: { ...process.env, ANTHROPIC_API_KEY: 'sk-test-123' } })
      })
    )
  })

  it('execute() omits env entirely when no key is configured ', async () => {
    clearAnthropicApiKey()
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))

    const provider = new AnthropicProvider()
    for await (const _ of provider.execute(step, context)) {
      // drain
    }

    const callArgs = mockQuery.mock.calls[0]?.[0] as { options?: Record<string, unknown> }
    expect(callArgs.options).not.toHaveProperty('env')
  })

  it('execute() sends a multimodal prompt with image content blocks when the model supports vision', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))

    const provider = new AnthropicProvider()
    const contextWithImage: RunContext = {
      ...context,
      images: [{ name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }]
    }
    for await (const _ of provider.execute(step, contextWithImage)) {
      // drain
    }

    const callArgs = mockQuery.mock.calls[0]?.[0] as { prompt: AsyncIterable<unknown> }
    expect(typeof callArgs.prompt).not.toBe('string')

    const promptMessages: unknown[] = []
    for await (const m of callArgs.prompt) promptMessages.push(m)

    expect(promptMessages).toEqual([
      {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            { type: 'text', text: expect.stringContaining('Task: Title') },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'ZmFrZS1wbmctYnl0ZXM=' } }
          ]
        }
      }
    ])
  })

  it('execute() sends a plain string prompt when the model does not support vision, even with images attached', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))

    const nonVisionStep: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llama3.1:8b' }
    const provider = new AnthropicProvider()
    const contextWithImage: RunContext = {
      ...context,
      images: [{ name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }]
    }
    for await (const _ of provider.execute(nonVisionStep, contextWithImage)) {
      // drain
    }

    const callArgs = mockQuery.mock.calls[0]?.[0] as { prompt: unknown }
    expect(typeof callArgs.prompt).toBe('string')
  })

  it('execute() appends OCR text when the model does not support vision but images are attached', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))

    const nonVisionStep: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llama3.1:8b' }
    const provider = new AnthropicProvider()
    const image = { name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }
    const contextWithImage: RunContext = { ...context, images: [image] }
    for await (const _ of provider.execute(nonVisionStep, contextWithImage)) {
      // drain
    }

    expect(mockBuildOcrFallbackText).toHaveBeenCalledWith([image])
    const callArgs = mockQuery.mock.calls[0]?.[0] as { prompt: string }
    expect(callArgs.prompt).toContain('hello world')
  })

  it('execute() tells the person about an unreadable image, and still runs the step', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))
    mockBuildOcrFallbackText.mockResolvedValue({ text: '[Attached image "shot.png" could not be read]', problems: ['shot.png is damaged'] })

    const nonVisionStep: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'ollama/llama3.1:8b' }
    const provider = new AnthropicProvider()
    const contextWithImage: RunContext = {
      ...context,
      images: [{ name: 'shot.png', mediaType: 'image/png', base64Data: 'ZmFrZS1wbmctYnl0ZXM=' }]
    }
    const seen: AgentMessage[] = []
    for await (const message of provider.execute(nonVisionStep, contextWithImage)) seen.push(message)

    expect(seen).toContainEqual(expect.objectContaining({ type: 'error', content: 'shot.png is damaged' }))

    const callArgs = mockQuery.mock.calls[0]?.[0] as { prompt: string }
    expect(callArgs.prompt).toContain('Task: Title')
    expect(callArgs.prompt).toContain('could not be read')
  })

  it('execute() wires attached MCP tools into the Agent SDK as a native in-process server, not when unattached', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))

    const mcpTools = new Map<string, McpTool>([['echo', { name: 'echo', call: async () => ({ content: 'echoed' }) }]])
    const stepWithTools: InvokeModelStep = { ...step, mcp_servers: ['echo'] }
    const contextWithTools: RunContext = { ...context, mcpTools }

    const provider = new AnthropicProvider()
    for await (const _ of provider.execute(stepWithTools, contextWithTools)) {
      // drain
    }

    const optionsWithTools = mockQuery.mock.calls[0]?.[0] as { options: { mcpServers?: Record<string, unknown> } }
    expect(optionsWithTools.options.mcpServers).toHaveProperty('shopfloor')

    mockQuery.mockClear()
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))
    for await (const _ of provider.execute(step, context)) {
      // drain — no mcp_servers attached, no mcpTools in context
    }
    const optionsWithoutTools = mockQuery.mock.calls[0]?.[0] as { options: { mcpServers?: Record<string, unknown> } }
    expect(optionsWithoutTools.options.mcpServers).toBeUndefined()
  })

  describe('what Claude may do', () => {
    async function optionsFor(ctx: RunContext): Promise<Options> {
      mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))
      for await (const _ of new AnthropicProvider().execute(step, ctx)) {
        // drain
      }
      return (mockQuery.mock.calls.at(-1)?.[0] as { options: Options }).options
    }

    it('gives a caller that only wants an answer no tools', async () => {
      expect(await optionsFor(context)).toMatchObject({ tools: [], permissionMode: 'dontAsk' })
    })

    it('lets an agent step edit, and sandboxes its commands with no way around the sandbox', async () => {
      const options = await optionsFor({ ...context, canEdit: true })
      expect(options.permissionMode).toBe('acceptEdits')
      expect(options.tools).toBeUndefined()
      expect(options.sandbox).toMatchObject({ enabled: true, allowUnsandboxedCommands: false })
    })

    it('refuses whatever would need a person, and says why', async () => {
      const { canUseTool } = await optionsFor({ ...context, canEdit: true })
      const ask = (tool: string) => canUseTool?.(tool, {}, {} as never)
      expect(await ask('Bash')).toMatchObject({ behavior: 'deny', message: expect.stringContaining('cannot be limited') })
      expect(await ask('WebFetch')).toMatchObject({ behavior: 'deny', message: expect.stringContaining('WebFetch') })
    })

    it("refuses edits outside the run's copy, even ones the person's own settings allow", async () => {
      const { hooks } = await optionsFor({ ...context, canEdit: true })
      const hook = hooks?.PreToolUse?.[0].hooks[0]
      const edit = (file_path: string) =>
        hook?.({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path } } as never, undefined, {} as never)
      const refused = { hookSpecificOutput: { permissionDecision: 'deny' } }
      expect(await edit(join(context.worktreePath, 'src/a.ts'))).toEqual({})
      expect(await edit(join(context.worktreePath, '../elsewhere.ts'))).toMatchObject(refused)
      expect(await edit(join(context.worktreePath, '.git/hooks/pre-commit'))).toMatchObject(refused)
    })
  })

  describe('with its commands in the run space', () => {
    it('has file tools only, which see nothing outside the copy', async () => {
      mockQuery.mockReturnValue(messages([]))
      for await (const _ of new AnthropicProvider().execute({ ...step, run_space: true }, { ...context, canEdit: true })) {
        // drain
      }
      const { tools, hooks, systemPrompt } = (mockQuery.mock.calls.at(-1)?.[0] as { options: Options }).options
      expect(tools).toEqual(['Read', 'Glob', 'Grep', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
      expect(systemPrompt).toContain('run_command')
      const use = async (tool_name: string, tool_input: object): Promise<string> => {
        const said = await hooks?.PreToolUse?.[0].hooks[0]({ hook_event_name: 'PreToolUse', tool_name, tool_input } as never, undefined, {} as never)
        return said != null && 'hookSpecificOutput' in said ? 'refused' : 'allowed'
      }
      expect(await use('Read', { file_path: join(context.worktreePath, 'a.ts') })).toBe('allowed')
      expect(await use('Grep', { pattern: '../..' })).toBe('allowed')
      expect(await use('Glob', { pattern: '**/*.{ts,tsx}' })).toBe('allowed')
      expect(await use('Read', { file_path: '/etc/passwd' })).toBe('refused')
      expect(await use('Grep', { pattern: 'key', path: '../..' })).toBe('refused')
      expect(await use('Glob', { pattern: '../../**' })).toBe('refused')
      expect(await use('Glob', { pattern: '{src,../..}/**' })).toBe('refused')
      expect(await use('Glob', { pattern: '~/.ssh/*' })).toBe('refused')
    })
  })

  it('fails when Claude reports an error as its result', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key' }]))
    await expect(async () => {
      for await (const _ of new AnthropicProvider().execute(step, context)) {
        // drain
      }
    }).rejects.toThrow('Invalid API key')
  })

  it('starts the Claude program from the unpacked copy in an installed app', () => {
    expect(unpackedPath('/opt/Shopfloor/resources/app.asar/node_modules/x/claude')).toBe(
      '/opt/Shopfloor/resources/app.asar.unpacked/node_modules/x/claude'
    )
    expect(unpackedPath('C:\\S\\app.asar\\node_modules\\claude.exe')).toBe('C:\\S\\app.asar.unpacked\\node_modules\\claude.exe')
    expect(unpackedPath('/home/me/app.asar.unpacked/claude')).toBe('/home/me/app.asar.unpacked/claude')
  })

  it('the SDK server tool handler calls through to the registered McpTool and shapes a CallToolResult', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))

    const call = vi.fn().mockResolvedValue({
      content: 'echoed',
      images: [{ name: 'shot.png', dataUrl: 'data:image/png;base64,AAAA' }]
    })
    const mcpTools = new Map<string, McpTool>([['echo', { name: 'echo', call }]])
    const stepWithTools: InvokeModelStep = { ...step, mcp_servers: ['echo'] }
    const contextWithTools: RunContext = { ...context, mcpTools }

    const provider = new AnthropicProvider()
    for await (const _ of provider.execute(stepWithTools, contextWithTools)) {
      // drain
    }

    const callArgs = mockQuery.mock.calls[0]?.[0] as {
      options: { mcpServers: { shopfloor: { instance: { tools: Array<{ name: string; handler: (args: object) => Promise<unknown> }> } } } }
    }
    const echoTool = callArgs.options.mcpServers.shopfloor.instance.tools.find((t) => t.name === 'echo')
    expect(echoTool).toBeDefined()
    if (echoTool == null) throw new Error('unreachable')

    const result = await echoTool.handler({ text: 'hi' })
    expect(call).toHaveBeenCalledWith({ text: 'hi' })
    expect(result).toEqual({
      content: [
        { type: 'text', text: 'echoed' },
        { type: 'image', data: 'AAAA', mimeType: 'image/png' }
      ]
    })
  })

  it('execute() maps a tool_use/tool_result turn into shared tool-call/tool-result transcript messages', async () => {
    mockQuery.mockReturnValue(
      messages([
        {
          type: 'assistant',
          message: { content: [{ type: 'tool_use', id: 'call_1', name: 'echo', input: { text: 'hi' } }] }
        },
        {
          type: 'user',
          message: {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'call_1',
                content: [
                  { type: 'text', text: 'echoed:hi' },
                  { type: 'image', data: 'AAAA', mimeType: 'image/png' }
                ]
              }
            ]
          }
        },
        { type: 'result', subtype: 'success' }
      ])
    )

    const mcpTools = new Map<string, McpTool>([['echo', { name: 'echo', call: async () => ({ content: 'echoed:hi' }) }]])
    const stepWithTools: InvokeModelStep = { ...step, mcp_servers: ['echo'] }
    const contextWithTools: RunContext = { ...context, mcpTools }

    const provider = new AnthropicProvider()
    const out: AgentMessage[] = []
    for await (const msg of provider.execute(stepWithTools, contextWithTools)) out.push(msg)

    const toolCall = out.find((m) => m.type === 'tool-call')
    const toolResult = out.find((m) => m.type === 'tool-result')
    expect(toolCall).toBeDefined()
    expect(toolResult).toBeDefined()
    if (toolResult == null) throw new Error('unreachable')
    expect(JSON.parse(toolResult.content)).toEqual({ id: 'call_1', name: 'echo', content: 'echoed:hi' })
    expect(toolResult.images).toEqual([{ name: 'image-0.png', dataUrl: 'data:image/png;base64,AAAA' }])
  })

  it('execute() keeps keys away from Claude Code when the person chose their subscription', async () => {
    await saveAnthropicApiKey('sk-saved')
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-of-the-computer')
    signIn = 'subscription'
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))
    try {
      for await (const _ of new AnthropicProvider().execute(step, context)) {
        // drain
      }
    } finally {
      vi.unstubAllEnvs()
    }
    const { env } = (mockQuery.mock.calls[0]?.[0] as { options: Options }).options
    expect(env).toMatchObject({ PATH: process.env['PATH'] })
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
  })

  it('execute() does not fall back to the subscription when the person chose a key and there is none', async () => {
    signIn = 'api_key'
    await expect(new AnthropicProvider().execute(step, context)[Symbol.asyncIterator]().next()).rejects.toThrow('none is saved')
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('ping() only looks for a key when there is one, and remembers a sign-in it found', async () => {
    await saveAnthropicApiKey('sk-saved')
    expect(await new AnthropicProvider().ping()).toBe(true)
    expect(mockQuery).not.toHaveBeenCalled()

    clearAnthropicApiKey()
    mockQuery.mockReturnValue({ accountInfo: async () => ({ apiProvider: 'firstParty', subscriptionType: 'Claude Max' }), close: vi.fn() })
    const provider = new AnthropicProvider()
    expect(await provider.ping()).toBe(true)
    expect(await provider.ping()).toBe(true)
    expect(mockQuery).toHaveBeenCalledTimes(1)
  })

  it('testConnection() returns true when the run reports success', async () => {
    mockQuery.mockReturnValue(messages([{ type: 'result', subtype: 'success' }]))
    const provider = new AnthropicProvider()
    expect(await provider.testConnection()).toBe(true)
  })

  it('testConnection() returns false when query() throws', async () => {
    mockQuery.mockImplementation(() => {
      throw new Error('not authenticated')
    })
    const provider = new AnthropicProvider()
    expect(await provider.testConnection()).toBe(false)
  })

  it('listModels() returns anthropic/-prefixed model ids', () => {
    const provider = new AnthropicProvider()
    expect(provider.listModels()).toContain('anthropic/claude-sonnet-5-5')
  })
})

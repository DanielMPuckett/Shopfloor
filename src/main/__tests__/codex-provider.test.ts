import { describe, it, expect, vi, afterEach } from 'vitest'
import type { InvokeModelStep } from '@shared/pipeline-types'
import type { RunContext, AgentMessage } from '@shared/provider-types'

const mockSpawnPtyAndStream = vi.hoisted(() => vi.fn())
vi.mock('../providers/pty-utils', () => ({
  spawnPtyAndStream: mockSpawnPtyAndStream
}))

const mockReadLatestCodexUsage = vi.hoisted(() => vi.fn())
vi.mock('../providers/codex-usage', () => ({
  readLatestCodexUsage: mockReadLatestCodexUsage
}))

import { CodexProvider } from '../providers/codex-provider'

// Drains an AsyncIterable the way spawnPtyAndStream (a real async generator)
// would be consumed by `yield*` inside execute().
async function* ptyMessages(messages: AgentMessage[]): AsyncGenerator<AgentMessage> {
  for (const m of messages) yield m
}

describe('CodexProvider — usage capture (M5-05)', () => {
  const worktreePath = '/tmp/sf-codex-provider-test'
  const baseContext: RunContext = {
    taskTitle: 'Title',
    taskDescription: 'Description',
    worktreePath,
    runId: 'r1',
    portEnv: {}
  }
  const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'codex' }

  afterEach(() => {
    mockSpawnPtyAndStream.mockReset()
    mockReadLatestCodexUsage.mockReset()
  })

  it('yields a final tool-result message carrying usage read from the session log', async () => {
    mockSpawnPtyAndStream.mockReturnValue(ptyMessages([{ type: 'token', content: 'hi', timestamp: 1 }]))
    mockReadLatestCodexUsage.mockReturnValue({ inputTokens: 150, outputTokens: 35, cachedInputTokens: 80 })

    const provider = new CodexProvider()
    const messages: AgentMessage[] = []
    for await (const msg of provider.execute(step, baseContext)) messages.push(msg)

    expect(mockReadLatestCodexUsage).toHaveBeenCalledWith(worktreePath, expect.any(Number))
    expect(messages).toHaveLength(2)
    expect(messages[1]).toMatchObject({ type: 'tool-result', inputTokens: 150, outputTokens: 35 })
  })

  it('puts the input from earlier steps in the prompt', async () => {
    mockSpawnPtyAndStream.mockReturnValue(ptyMessages([]))
    mockReadLatestCodexUsage.mockReturnValue({})
    for await (const _ of new CodexProvider().execute(step, { ...baseContext, inputText: 'INPUT' })) {
      // drain
    }
    const { args } = mockSpawnPtyAndStream.mock.calls[0][0] as { args: string[] }
    expect(args[args.length - 1]).toContain('Description\nINPUT\nExecute step')
  })

  it('yields an explicit "unavailable" tool-result message with no token fields when the session log has no usage', async () => {
    mockSpawnPtyAndStream.mockReturnValue(ptyMessages([{ type: 'token', content: 'hi', timestamp: 1 }]))
    mockReadLatestCodexUsage.mockReturnValue({})

    const provider = new CodexProvider()
    const messages: AgentMessage[] = []
    for await (const msg of provider.execute(step, baseContext)) messages.push(msg)

    const usageMessage = messages[messages.length - 1]
    expect(usageMessage.type).toBe('tool-result')
    expect(usageMessage.content).toMatch(/unavailable/i)
    expect(usageMessage.inputTokens).toBeUndefined()
    expect(usageMessage.outputTokens).toBeUndefined()
  })

  it('never calls readLatestCodexUsage, and lets the error propagate, when the PTY session itself throws', async () => {
    mockSpawnPtyAndStream.mockImplementation(async function* () {
      throw new Error('pty died')
    })

    const provider = new CodexProvider()
    await expect(async () => {
      for await (const _ of provider.execute(step, baseContext)) {
        // drain
      }
    }).rejects.toThrow(/Codex CLI failed/)

    expect(mockReadLatestCodexUsage).not.toHaveBeenCalled()
  })
})

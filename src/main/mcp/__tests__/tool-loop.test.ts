import { describe, it, expect } from 'vitest'
import { runToolLoop, type McpTool } from '../tool-loop'
import type { AgentMessage } from '../../../shared/provider-types'

async function* streamOf(messages: AgentMessage[]): AsyncGenerator<AgentMessage> {
  for (const m of messages) yield m
}

async function collect<T>(gen: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = []
  for await (const item of gen) out.push(item)
  return out
}

function fakeTextTool(name: string, response: string): McpTool {
  return {
    name,
    call: async () => ({ content: response })
  }
}

function fakeImageTool(name: string): McpTool {
  return {
    name,
    call: async () => ({
      content: 'screenshot taken',
      images: [{ name: 'screenshot.png', dataUrl: 'data:image/png;base64,AAAA' }]
    })
  }
}

describe('runToolLoop', () => {
  it('passes non-tool-call messages through unchanged', async () => {
    const input: AgentMessage[] = [{ type: 'token', content: 'hello', timestamp: 1 }]
    const out = await collect(runToolLoop(streamOf(input), new Map()))
    expect(out).toEqual(input)
  })

  it('executes an attached tool and yields a tool-result after the tool-call', async () => {
    const call: AgentMessage = {
      type: 'tool-call',
      content: JSON.stringify({ id: '1', name: 'echo', args: { text: 'hi' } }),
      timestamp: 1
    }
    const tools = new Map([['echo', fakeTextTool('echo', 'hi back')]])
    const out = await collect(runToolLoop(streamOf([call]), tools))

    expect(out).toHaveLength(2)
    expect(out[0]).toBe(call)
    expect(out[1].type).toBe('tool-result')
    const payload = JSON.parse(out[1].content) as { id: string; name: string; content: string }
    expect(payload).toEqual({ id: '1', name: 'echo', content: 'hi back' })
  })

  it('carries images through on an image-bearing tool result', async () => {
    const call: AgentMessage = {
      type: 'tool-call',
      content: JSON.stringify({ id: '2', name: 'screenshot', args: {} }),
      timestamp: 1
    }
    const tools = new Map([['screenshot', fakeImageTool('screenshot')]])
    const out = await collect(runToolLoop(streamOf([call]), tools))

    expect(out[1].images).toEqual([{ name: 'screenshot.png', dataUrl: 'data:image/png;base64,AAAA' }])
  })

  it('yields an error message when the called tool is not attached', async () => {
    const call: AgentMessage = {
      type: 'tool-call',
      content: JSON.stringify({ id: '3', name: 'missing-tool', args: {} }),
      timestamp: 1
    }
    const out = await collect(runToolLoop(streamOf([call]), new Map()))

    expect(out).toHaveLength(2)
    expect(out[1].type).toBe('error')
    expect(out[1].content).toContain('missing-tool')
  })

  it('handles a stream with multiple tool calls to different tools', async () => {
    const calls: AgentMessage[] = [
      { type: 'tool-call', content: JSON.stringify({ id: '1', name: 'a', args: {} }), timestamp: 1 },
      { type: 'tool-call', content: JSON.stringify({ id: '2', name: 'b', args: {} }), timestamp: 2 }
    ]
    const tools = new Map([
      ['a', fakeTextTool('a', 'result-a')],
      ['b', fakeTextTool('b', 'result-b')]
    ])
    const out = await collect(runToolLoop(streamOf(calls), tools))

    expect(out).toHaveLength(4)
    expect(JSON.parse(out[1].content).content).toBe('result-a')
    expect(JSON.parse(out[3].content).content).toBe('result-b')
  })
})

import { createServer } from 'http'
import type { AddressInfo } from 'net'

// Stands in for the Claude model, so that the real Claude Code program can be
// run in tests without an account. Each request that offers tools gets the next
// of the given answers, and "done" once there are none left.

export type ClaudeAnswer =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; name: string; input: Record<string, unknown> }

export interface FakeClaudeModel {
  /** For the program's `ANTHROPIC_BASE_URL`. */
  url: string
  /** A function gets the request, for an answer that depends on what the agent was asked. */
  answers: Array<ClaudeAnswer | ((request: string) => ClaudeAnswer)>
  /** What the program sent, as JSON. */
  requests: string[]
  /** The key or the sign-in that came with each request. */
  credentials: string[]
  stop: () => Promise<void>
}

export async function startFakeClaudeModel(): Promise<FakeClaudeModel> {
  const answers: FakeClaudeModel['answers'] = []
  const requests: string[] = []
  const credentials: string[] = []
  let count = 0

  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk: Buffer) => (body += chunk.toString()))
    request.on('end', () => {
      if (!/^\/v1\/messages(\?|$)/.test(request.url ?? '')) {
        response.writeHead(404).end('{}')
        return
      }
      requests.push(body)
      credentials.push(String(request.headers['x-api-key'] ?? request.headers.authorization))
      const { stream, tools, model } = JSON.parse(body) as { stream?: boolean; tools?: object[]; model: string }
      // Side requests, such as one for a title, have no tools.
      const next = (tools?.length ?? 0) > 0 ? answers.shift() : undefined
      const { type, ...answer } = (typeof next === 'function' ? next(body) : next) ?? { type: 'text' as const, text: 'done' }
      const block = type === 'text' ? { type, ...answer } : { type, id: `toolu_${++count}`, ...answer }
      const message = {
        id: `msg_${count}`,
        type: 'message',
        role: 'assistant',
        model,
        stop_reason: type === 'text' ? 'end_turn' : 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 }
      }
      if (stream !== true) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ ...message, content: [block] }))
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const event of streamEvents(message, block)) {
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      }
      response.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    answers,
    requests,
    credentials,
    stop: () => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(() => resolve()))
    }
  }
}

function streamEvents(
  { stop_reason, ...message }: { stop_reason: string; usage: object },
  block: { type: string; text?: string; input?: object }
): Array<{ type: string }> {
  const [start, delta] =
    block.type === 'text'
      ? [{ ...block, text: '' }, { type: 'text_delta', text: block.text }]
      : [{ ...block, input: {} }, { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }]
  const events = [
    { type: 'message_start', message: { ...message, content: [], stop_reason: null } },
    { type: 'content_block_start', index: 0, content_block: start },
    { type: 'content_block_delta', index: 0, delta },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: message.usage },
    { type: 'message_stop' }
  ]
  return events
}

import { createServer } from 'http'
import type { AddressInfo } from 'net'

// Stands in for the models behind Codex and Grok Build, so that the real
// programs can be run in tests without an account. Each request from the agent
// gets the next of the given tool calls, and "Finished." once there are none left.

export interface ToolCall {
  name: string
  /** The tool server, for Codex, such as "mcp__words". */
  namespace?: string
  args: Record<string, unknown>
}

export interface FakeOpenAiModel {
  /** Ends in `/v1`. */
  url: string
  /** A function gets the request, for a call that depends on what the agent was asked. */
  answers: Array<ToolCall | ((request: string) => ToolCall)>
  /** What the program sent, as JSON. */
  requests: string[]
  stop: () => Promise<void>
}

/** For `config.toml` in `CODEX_HOME`. */
export const codexConfig = (url: string): string => `model = "fake"
model_provider = "fake"
[model_providers.fake]
name = "fake"
base_url = "${url}"
wire_api = "responses"
`

/** For `config.toml` in `GROK_HOME`. */
export const grokConfig = (url: string): string => `[models]
default = "fake"
[model.fake]
model = "fake"
base_url = "${url}"
api_key = "none"
api_backend = "chat_completions"
context_window = 100000
`

export async function startFakeOpenAiModel(): Promise<FakeOpenAiModel> {
  const answers: FakeOpenAiModel['answers'] = []
  const requests: string[] = []
  let count = 0

  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk: Buffer) => (body += chunk.toString()))
    request.on('end', () => {
      if (request.method === 'GET') {
        response.end(JSON.stringify({ object: 'list', data: [{ id: 'fake', object: 'model' }] }))
        return
      }
      requests.push(body)
      const { tools = [] } = JSON.parse(body) as { tools?: Array<{ name?: string; function?: { name: string } }> }
      // Side requests, such as Grok Build's for a title, don't offer these tools.
      const isAgent = tools.some((tool) => ['exec_command', 'read_file', 'view_image'].includes(tool.name ?? tool.function?.name ?? ''))
      const events = request.url?.endsWith('/responses') === true ? responsesEvents : chatEvents
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const next = isAgent ? answers.shift() : undefined
      for (const event of events(typeof next === 'function' ? next(body) : next, `call_${++count}`)) {
        const type = 'type' in event ? `event: ${String(event.type)}\n` : ''
        response.write(`${type}data: ${JSON.stringify(event)}\n\n`)
      }
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    answers,
    requests,
    stop: () => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(() => resolve()))
    }
  }
}

/** Codex */
function responsesEvents(call: ToolCall | undefined, id: string): object[] {
  const item =
    call != null
      ? { type: 'function_call', id: `item_${id}`, call_id: id, name: call.name, namespace: call.namespace, arguments: JSON.stringify(call.args) }
      : { type: 'message', id: `item_${id}`, role: 'assistant', content: [{ type: 'output_text', text: 'Finished.' }] }
  const usage = { input_tokens: 10, output_tokens: 5, total_tokens: 15 }
  return [
    { type: 'response.created', response: { id: `response_${id}` } },
    { type: 'response.output_item.done', item },
    { type: 'response.completed', response: { id: `response_${id}`, usage } }
  ]
}

/** Grok Build */
function chatEvents(call: ToolCall | undefined, id: string): object[] {
  const chunk = (delta: object, finish_reason: string | null): object => ({
    id: 'x',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'fake',
    choices: [{ index: 0, delta, finish_reason }],
    ...(finish_reason != null ? { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } } : {})
  })
  if (call == null) return [chunk({ role: 'assistant', content: 'Finished.' }, null), chunk({}, 'stop')]
  const made = { index: 0, id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }
  return [chunk({ role: 'assistant', tool_calls: [made] }, null), chunk({}, 'tool_calls')]
}

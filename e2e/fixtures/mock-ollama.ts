import http from 'http'
import { SAMPLE_CIRCUIT, SAMPLE_LABEL } from '../../src/shared/sample-project'

export interface MockOllamaServer {
  port: number
  stop: () => Promise<void>
  /** Keeps every answer back until the function it gives is called, as a slow model would. */
  hold: () => () => void
}

interface Message {
  role: string
  content?: string
  tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> } }>
}

/** The agent of the sample project. On its first try it only looks, so the check after it sends it back. */
function repair(messages: Message[]): Message {
  const tools = messages.filter((m) => m.role === 'tool').length
  const wasSentBack = messages.some((m) => m.role !== 'tool' && m.content?.includes('Label with one pin') === true)
  const call = (name: string, args: Record<string, unknown>): Message => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] })
  if (tools === 0) return wasSentBack ? call('edit_file', { path: SAMPLE_CIRCUIT, old_text: SAMPLE_LABEL.wrong, new_text: SAMPLE_LABEL.right }) : call('schematic_editor_check_wiring', {})
  if (tools === 1) return call('write_file', { path: 'notes.md', content: wasSentBack ? 'I corrected the label.\n' : 'I looked at the wiring.\n' })
  return { role: 'assistant', content: wasSentBack ? 'The label is right now.' : 'I looked at it.' }
}

function exerciseAbout(text: string): Record<string, string> {
  return {
    type: 'implement',
    title: 'Return the greeting',
    // Only there when it was really given the run's change
    change: /^\+hello.*$/m.exec(text)?.[0] ?? 'no change given',
    startingCode: 'module.exports = () => {}',
    solution: "module.exports = () => 'hello'",
    check: "if (require('./exercise.cjs')() !== 'hello') throw new Error('It should return hello')"
  }
}

export async function startMockOllama(): Promise<MockOllamaServer> {
  let held = Promise.resolve()
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/api/version') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ version: '0.0.0' }))
        return
      }

      if (req.method === 'GET' && req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ models: [{ name: 'tinyllama' }] }))
        return
      }

      if (req.method === 'POST' && req.url === '/api/show') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ capabilities: ['completion', 'tools'] }))
        return
      }

      if (req.method === 'POST' && req.url === '/api/chat') {
        let body = ''
        req.on('data', (chunk: Buffer) => (body += chunk.toString()))
        req.on('end', () => void held.then(() => {
          const { messages, tools = [] } = JSON.parse(body) as {
            messages: Message[]
            tools?: Array<{ function: { name: string } }>
          }
          const text = messages.map((message) => message.content ?? '').join('\n')
          // Like a real model: writes a file, then answers once it sees the
          // tool's result. Given the test tool server or a tool of Shopfloor's, it calls that. Asked for an exercise, it writes one about the change.
          // Its work gets a better grade once it has the skill it wrote after a low one.
          const answers = text.includes(`Repair the wiring in ${SAMPLE_CIRCUIT}`)
            ? [repair(messages)]
            : text.includes('You are a grading agent')
            ? [{ content: JSON.stringify([{ dimension: 'manners', grade: text.includes('hello, friend') ? 'A' : 'D', rationale: 'The greeting is short.' }]) }]
            : text.includes('Rewrite the skill') || text.includes('There is no skill for this dimension yet')
            ? [{ content: 'Write hello, friend.' }]
            : text.includes('Another agent has just changed the files')
            ? [{ content: 'I checked it. Nothing to change.' }]
            : text.includes('Write an exercise about this change')
            ? [{ content: JSON.stringify(exerciseAbout(text)) }]
            : tools.some((tool) => tool.function.name === 'work_board_and_backlog_check_ready') && !text.includes('Not ready')
            ? [{ content: '', tool_calls: [{ function: { name: 'work_board_and_backlog_check_ready', arguments: {} } }] }]
            : tools.some((tool) => tool.function.name === 'secret_word') && !text.includes('The word is')
            ? [{ content: '', tool_calls: ['secret_word', 'draw'].map((name) => ({ function: { name, arguments: {} } })) }]
            : messages.some((message) => message.role === 'tool')
            ? [{ content: 'Hello' }, { content: ' world' }]
            : [{ content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'hello.txt', content: text.includes('Write hello, friend.') ? 'hello, friend' : 'hello' } } }] }]
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
          for (const message of answers) {
            res.write(JSON.stringify({ model: 'tinyllama', message: { ...message, role: 'assistant' }, done: false }) + '\n')
          }
          res.end(JSON.stringify({ model: 'tinyllama', message: { role: 'assistant', content: '' }, done: true }) + '\n')
        }))
        return
      }

      res.writeHead(404)
      res.end()
    })

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({
        port: addr.port,
        hold: () => {
          let letGo = (): void => undefined
          held = new Promise((done) => (letGo = done))
          return letGo
        },
        stop: () => {
          server.closeAllConnections()
          return new Promise((res, rej) => server.close((err) => (err ? rej(err) : res())))
        },
      })
    })
  })
}

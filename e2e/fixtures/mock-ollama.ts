import http from 'http'

export interface MockOllamaServer {
  port: number
  stop: () => Promise<void>
}

export async function startMockOllama(): Promise<MockOllamaServer> {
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
        req.on('end', () => {
          const { messages } = JSON.parse(body) as { messages: Array<{ role: string }> }
          // Like a real model: writes a file, then answers once it sees the
          // tool's result.
          const answers = messages.some((message) => message.role === 'tool')
            ? [{ content: 'Hello' }, { content: ' world' }]
            : [{ content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'hello.txt', content: 'hello' } } }] }]
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
          for (const message of answers) {
            res.write(JSON.stringify({ model: 'tinyllama', message: { role: 'assistant', ...message }, done: false }) + '\n')
          }
          res.end(JSON.stringify({ model: 'tinyllama', message: { role: 'assistant', content: '' }, done: true }) + '\n')
        })
        return
      }

      res.writeHead(404)
      res.end()
    })

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({
        port: addr.port,
        stop: () => {
          server.closeAllConnections()
          return new Promise((res, rej) => server.close((err) => (err ? rej(err) : res())))
        },
      })
    })
  })
}

import http from 'http'

export interface MockOllamaServer {
  port: number
  stop: () => Promise<void>
}

export async function startMockOllama(): Promise<MockOllamaServer> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ models: [{ name: 'tinyllama' }] }))
        return
      }

      if (req.method === 'POST' && req.url === '/api/chat') {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
        const chunks = [
          { model: 'tinyllama', message: { role: 'assistant', content: 'Hello' }, done: false },
          { model: 'tinyllama', message: { role: 'assistant', content: ' world' }, done: false },
          { model: 'tinyllama', message: { role: 'assistant', content: '' }, done: true },
        ]
        for (const chunk of chunks) {
          res.write(JSON.stringify(chunk) + '\n')
        }
        res.end()
        return
      }

      res.writeHead(404)
      res.end()
    })

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number }
      resolve({
        port: addr.port,
        stop: () => new Promise((res, rej) => server.close((err) => err ? rej(err) : res())),
      })
    })
  })
}

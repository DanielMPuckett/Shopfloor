// A small tool server for tests: `node tool-server.cjs [word]`. "secret_word"
// answers with the word, and "draw" with a picture.
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js')
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js')
const { z } = require('zod')

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

if (process.argv[2] === 'broken') {
  console.error('This server is broken on purpose.')
  process.exit(1)
}

const server = new McpServer({ name: 'test', version: '1.0.0' })
server.registerTool(
  'secret_word',
  { description: 'Tells the secret word', inputSchema: { loud: z.boolean().optional().describe('In capitals') } },
  ({ loud }) => {
    const word = process.argv[2] ?? 'marmot'
    return { content: [{ type: 'text', text: `The word is ${loud ? word.toUpperCase() : word}` }] }
  }
)
server.registerTool('draw', { description: 'Draws a picture' }, () => ({
  content: [{ type: 'image', data: PIXEL, mimeType: 'image/png' }]
}))
server.registerTool('fail', { description: 'Always fails' }, () => {
  throw new Error('It failed on purpose')
})
void server.connect(new StdioServerTransport())

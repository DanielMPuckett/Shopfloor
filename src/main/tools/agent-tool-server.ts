import { readFile } from 'fs/promises'
import { connect } from 'net'
import { createInterface } from 'readline'
import type { BridgeAddress, BridgeAnswer, BridgeRequest } from './agent-bridge'

/** `shopfloor agent-tools <file>`: a tool server that passes every call on to the app (agent-bridge.ts). */
export async function serveAgentTools(file: string): Promise<void> {
  const [{ Server }, { StdioServerTransport }, { CallToolRequestSchema, ListToolsRequestSchema }] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/index.js'),
    import('@modelcontextprotocol/sdk/server/stdio.js'),
    import('@modelcontextprotocol/sdk/types.js')
  ])
  const { address, token } = JSON.parse(await readFile(file, 'utf8')) as BridgeAddress
  const socket = connect(address)
  const waiting = new Map<number, (answer: BridgeAnswer) => void>()
  let count = 0
  createInterface({ input: socket }).on('line', (line) => {
    const reply = JSON.parse(line) as BridgeAnswer
    waiting.get(reply.id)?.(reply)
    waiting.delete(reply.id)
  })
  const ask = (request: { method: 'list' } | { method: 'call'; name: string; args: Record<string, unknown> }): Promise<BridgeAnswer> =>
    new Promise((resolve) => {
      const id = ++count
      waiting.set(id, resolve)
      socket.write(`${JSON.stringify({ ...request, id, token } satisfies BridgeRequest)}\n`)
    })

  const server = new Server({ name: 'shopfloor', version: '1.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const reply = await ask({ method: 'list' })
    if ('error' in reply) throw new Error(reply.error)
    return { tools: reply.value as Array<{ name: string; inputSchema: { type: 'object' } }> }
  })
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const reply = await ask({ method: 'call', name: params.name, args: params.arguments ?? {} })
    return 'error' in reply
      ? { isError: true, content: [{ type: 'text', text: reply.error }] }
      : { content: [{ type: 'text', text: String(reply.value) }] }
  })

  const ended = new Promise<void>((resolve, reject) => {
    // The app closes it when the step ends, and the AI tool closes its input when it is done
    socket.once('close', resolve)
    socket.once('error', reject)
    process.stdin.once('end', resolve)
  })
  await server.connect(new StdioServerTransport())
  await ended
  socket.destroy()
  await server.close()
}

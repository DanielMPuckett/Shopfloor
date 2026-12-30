import { randomUUID } from 'crypto'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { createServer, type Socket } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { createInterface } from 'readline'
import type { McpServerDefinition, McpTool } from '../../shared/provider-types'
import { shopfloorProgram } from './shopfloor-command'

// ---------------------------------------------------------------------------
// Codex and Grok Build start their tool servers themselves, as programs. This
// gives them one that passes every call on to the app, where the step's tools
// run, a person is asked and each use is recorded. The other end is
// `shopfloor agent-tools` (agent-tool-server.ts).
// ---------------------------------------------------------------------------

/** What the server program finds in the file it is given. */
export interface BridgeAddress {
  address: string
  token: string
}

export type BridgeRequest = { id: number; token: string } & ({ method: 'list' } | { method: 'call'; name: string; args: Record<string, unknown> })
export type BridgeAnswer = { id: number } & ({ value: unknown } | { error: string })

export async function openAgentBridge(tools: ReadonlyMap<string, McpTool>): Promise<{ server: McpServerDefinition; close: () => Promise<void> }> {
  // Only this person can open the folder. Windows pipes have no folder, which is what the token is for.
  const folder = await mkdtemp(join(tmpdir(), 'shopfloor-tools-'))
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\shopfloor-${randomUUID()}` : join(folder, 'socket')
  const token = randomUUID()
  const sockets = new Set<Socket>()

  const server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => socket.destroy())
    createInterface({ input: socket }).on('line', (line) => {
      void answer(line, token, tools).then((reply) => {
        if (reply == null) socket.destroy()
        else if (!socket.destroyed) socket.write(`${JSON.stringify(reply)}\n`)
      })
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(address, resolve)
  })

  const file = join(folder, 'address.json')
  await writeFile(file, JSON.stringify({ address, token } satisfies BridgeAddress), { mode: 0o600 })
  const { command, args, env } = shopfloorProgram()
  return {
    server: { command, args: [...args, 'agent-tools', file], env },
    close: async () => {
      sockets.forEach((socket) => socket.destroy())
      await new Promise((resolve) => server.close(resolve))
      await rm(folder, { recursive: true, force: true })
    }
  }
}

async function answer(line: string, token: string, tools: ReadonlyMap<string, McpTool>): Promise<BridgeAnswer | null> {
  let request: BridgeRequest
  try {
    request = JSON.parse(line) as BridgeRequest
  } catch {
    return null
  }
  if (request.token !== token) return null
  const { id } = request
  if (request.method === 'list') {
    return { id, value: [...tools.values()].map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }
  }
  const tool = tools.get(request.name)
  if (tool == null) return { id, error: `There is no tool "${request.name}" for this step.` }
  try {
    return { id, value: (await tool.call(request.args)).content }
  } catch (err) {
    return { id, error: err instanceof Error ? err.message : String(err) }
  }
}

import { rmSync } from 'fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { McpTool } from '../../../shared/provider-types'
import { BUILT_TOOLS } from '../../../shared/tools'
import { KNOWN_ITEM_TYPES, itemFormat } from '../../../shared/item-types'
import { buildCommand } from '../../testing/build-command'
import { startToolServer } from '../../mcp/tool-server'
import { openAgentBridge } from '../agent-bridge'
import { agentToolName } from '../agent-tools'
import { z } from 'zod'

const { program } = vi.hoisted(() => ({ program: { path: '' } }))
vi.mock('../shopfloor-command', () => ({ shopfloorProgram: () => ({ command: process.execPath, args: [program.path], env: { A: '1' } }) }))
beforeAll(async () => {
  program.path = await buildCommand()
})
afterAll(() => rmSync(program.path, { force: true }))

const add: McpTool = {
  name: 'add',
  description: 'Adds.',
  inputSchema: { type: 'object', properties: { a: { type: 'number' } }, required: ['a'] },
  call: async ({ a }) => {
    if (a === 0) throw new Error('Nothing to add')
    return { content: String(Number(a) + 1) }
  }
}

describe('the server that gives Codex and Grok Build a step’s tools', () => {
  it('passes the tools, their answers and their errors on', async () => {
    const bridge = await openAgentBridge(new Map([['add', add]]))
    const client = await startToolServer('shopfloor', bridge.server, process.cwd())
    try {
      expect(client.tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))).toEqual([
        { name: 'add', description: 'Adds.', inputSchema: add.inputSchema }
      ])
      expect(await Promise.all([1, 2].map((a) => client.tools[0].call({ a })))).toEqual([{ content: '2' }, { content: '3' }])
      expect(await client.tools[0].call({ a: 0 })).toEqual({ content: 'Error: Nothing to add' })
    } finally {
      await client.close()
      await bridge.close()
    }
  })
})

describe('what an agent is told about a tool', () => {
  it('has a name of its own that every AI tool accepts', () => {
    const names = BUILT_TOOLS.flatMap((tool) => tool.actions.map((action) => agentToolName(tool, action)))
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) expect(name).toMatch(/^\w{1,48}$/)
  })

  it('has formats that Claude’s program can read', () => {
    for (const type of KNOWN_ITEM_TYPES) expect(() => z.fromJSONSchema(itemFormat(type) as Parameters<typeof z.fromJSONSchema>[0]), type).not.toThrow()
  })
})

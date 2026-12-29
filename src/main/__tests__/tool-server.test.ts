import { tmpdir } from 'os'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import type { McpServerDefinition } from '../../shared/pipeline-types'
import { commandFromText, commandToText, parseToolServers } from '../../shared/tool-servers'
import { startToolServer, startToolServers } from '../mcp/tool-server'

const SERVER = resolve('src/shared/testing/tool-server.cjs')
const testServer = (word: string): McpServerDefinition => ({ command: 'node', args: [SERVER, word] })

describe('a tool server', () => {
  it('offers its tools, and answers with text, pictures and errors', async () => {
    const { tools, close } = await startToolServer('test', testServer('otter'), tmpdir())
    try {
      const call = (name: string, args = {}): unknown => tools.find((tool) => tool.name === name)?.call(args)
      expect(tools.map((tool) => tool.name)).toEqual(['secret_word', 'draw', 'fail'])
      expect(tools[0]).toMatchObject({ description: 'Tells the secret word', inputSchema: { properties: { loud: { type: 'boolean' } } } })
      expect(await call('secret_word', { loud: true })).toEqual({ content: 'The word is OTTER' })
      expect(await call('draw')).toMatchObject({ content: '(an image)', images: [{ name: 'image-1.png', dataUrl: expect.stringMatching(/^data:image\/png;base64,iVBOR/) }] })
      expect(await call('fail')).toEqual({ content: 'Error: It failed on purpose' })
    } finally {
      await close()
    }
  })

  it('says why it did not start', async () => {
    await expect(startToolServer('gone', { command: 'no-such-program-here' }, tmpdir())).rejects.toThrow(
      'The tool server "gone" did not start (no-such-program-here). The program was not found on this computer.'
    )
    await expect(startToolServer('test', testServer('broken'), tmpdir())).rejects.toThrow('This server is broken on purpose.')
  })

  it('shares a step with others, also when tools have the same name', async () => {
    const definitions = { one: testServer('ant'), two: testServer('bee') }
    const { tools, close } = await startToolServers(['one', 'two'], definitions, tmpdir())
    try {
      expect((await tools.get('secret_word')?.call({}))?.content).toBe('The word is ant')
      expect((await tools.get('two_secret_word')?.call({}))?.content).toBe('The word is bee')
    } finally {
      await close()
    }
    await expect(startToolServers(['one', 'three'], definitions, tmpdir())).rejects.toThrow('"three", which this project doesn\'t have')
  })
})

describe('the settings of a tool server', () => {
  it('are read from the file, without what is not a server', () => {
    expect(parseToolServers({ a: { command: 'npx', args: ['-y', 5, 'x'] }, b: null, c: { url: 'x' }, d: 'y' })).toEqual({ a: { command: 'npx', args: ['-y', 'x'] } })
    expect(parseToolServers(undefined)).toEqual({})
  })

  it('are a command as a person types it', () => {
    const typed = 'npx -y @playwright/mcp@latest --out "my folder" \'say "hi"\''
    expect(commandFromText(typed)).toEqual({ command: 'npx', args: ['-y', '@playwright/mcp@latest', '--out', 'my folder', 'say "hi"'] })
    expect(commandToText(commandFromText(typed))).toBe(typed)
    expect(commandFromText('  serve ')).toEqual({ command: 'serve' })
  })
})

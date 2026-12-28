import { describe, it, expect, afterEach } from 'vitest'
import { readFile, rm } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import {
  resolveAttachedMcpServers,
  buildCursorMcpConfigJson,
  writeCursorMcpConfig
} from '../providers/mcp-config-files'
import type { McpServerDefinition } from '@shared/provider-types'

describe('resolveAttachedMcpServers', () => {
  const definitions: Record<string, McpServerDefinition> = {
    playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] },
    unused: { command: 'npx', args: ['-y', 'unused-mcp'] }
  }

  it('narrows the full definition dictionary to only the names a step attached', () => {
    expect(resolveAttachedMcpServers(['playwright'], definitions)).toEqual({
      playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] }
    })
  })

  it('returns an empty object when no server names are given', () => {
    expect(resolveAttachedMcpServers(undefined, definitions)).toEqual({})
    expect(resolveAttachedMcpServers([], definitions)).toEqual({})
  })

  it('returns an empty object when no definitions are configured', () => {
    expect(resolveAttachedMcpServers(['playwright'], undefined)).toEqual({})
  })

  it('silently drops a name with no matching definition', () => {
    expect(resolveAttachedMcpServers(['playwright', 'ghost'], definitions)).toEqual({
      playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] }
    })
  })
})

describe('buildCursorMcpConfigJson', () => {
  it('renders the { mcpServers: { name: { command, args } } } shape', () => {
    const json = buildCursorMcpConfigJson({ playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } })
    expect(JSON.parse(json)).toEqual({ mcpServers: { playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } } })
  })
})

describe('writing config files to disk', () => {
  const worktreePath = join(tmpdir(), `sf-mcp-config-${Date.now()}`)

  afterEach(async () => {
    await rm(worktreePath, { recursive: true, force: true })
  })

  it('writeCursorMcpConfig writes a readable .cursor/mcp.json', async () => {
    await writeCursorMcpConfig(worktreePath, { echo: { command: 'echo-server' } })
    const content = await readFile(join(worktreePath, '.cursor', 'mcp.json'), 'utf-8')
    expect(JSON.parse(content)).toEqual({ mcpServers: { echo: { command: 'echo-server' } } })
  })
})

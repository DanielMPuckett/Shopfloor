import { describe, it, expect } from 'vitest'
import { resolveAttachedMcpServers } from '../providers/mcp-config-files'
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

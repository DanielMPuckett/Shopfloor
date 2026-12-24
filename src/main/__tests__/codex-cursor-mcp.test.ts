import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFile, rm } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import type { InvokeModelStep } from '@shared/pipeline-types'
import type { RunContext } from '@shared/provider-types'

const mockSpawnPtyAndStream = vi.fn()
vi.mock('../providers/pty-utils', () => ({
  spawnPtyAndStream: (...args: unknown[]) => mockSpawnPtyAndStream(...args)
}))

async function* emptyStream(): AsyncGenerator<never> {}

import { CodexProvider } from '../providers/codex-provider'
import { CursorProvider } from '../providers/cursor-provider'

describe('CodexProvider / CursorProvider — MCP server config passthrough', () => {
  const worktreePath = join(tmpdir(), `sf-codex-cursor-mcp-${Date.now()}`)
  const baseContext: RunContext = {
    taskTitle: 'Title',
    taskDescription: 'Description',
    worktreePath,
    runId: 'r1',
    portEnv: {}
  }

  afterEach(async () => {
    mockSpawnPtyAndStream.mockReset()
    await rm(worktreePath, { recursive: true, force: true })
  })

  it('CodexProvider writes .codex/config.toml with the attached server before spawning, and spawns full-auto unchanged', async () => {
    mockSpawnPtyAndStream.mockReturnValue(emptyStream())
    const step: InvokeModelStep = {
      type: 'invoke-model',
      name: 'agent',
      model: 'codex',
      mcp_servers: ['playwright']
    }
    const context: RunContext = {
      ...baseContext,
      mcpServerDefinitions: { playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } }
    }

    const provider = new CodexProvider()
    for await (const _ of provider.execute(step, context)) {
      // drain
    }

    const toml = await readFile(join(worktreePath, '.codex', 'config.toml'), 'utf-8')
    expect(toml).toContain('[mcp_servers.playwright]')
    expect(toml).toContain('command = "npx"')

    expect(mockSpawnPtyAndStream).toHaveBeenCalledWith(
      expect.objectContaining({ exe: 'codex', args: expect.arrayContaining(['--approval-mode', 'full-auto']) })
    )
  })

  it('CodexProvider writes no config file when no tools are attached', async () => {
    mockSpawnPtyAndStream.mockReturnValue(emptyStream())
    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'codex' }

    const provider = new CodexProvider()
    for await (const _ of provider.execute(step, baseContext)) {
      // drain
    }

    await expect(readFile(join(worktreePath, '.codex', 'config.toml'), 'utf-8')).rejects.toThrow()
  })

  it('CursorProvider writes .cursor/mcp.json and adds --approve-mcps when tools are attached', async () => {
    mockSpawnPtyAndStream.mockReturnValue(emptyStream())
    const step: InvokeModelStep = {
      type: 'invoke-model',
      name: 'agent',
      model: 'cursor',
      mcp_servers: ['playwright']
    }
    const context: RunContext = {
      ...baseContext,
      mcpServerDefinitions: { playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } }
    }

    const provider = new CursorProvider()
    for await (const _ of provider.execute(step, context)) {
      // drain
    }

    const json = await readFile(join(worktreePath, '.cursor', 'mcp.json'), 'utf-8')
    expect(JSON.parse(json)).toEqual({ mcpServers: { playwright: { command: 'npx', args: ['-y', '@playwright/mcp'] } } })

    expect(mockSpawnPtyAndStream).toHaveBeenCalledWith(
      expect.objectContaining({ exe: 'cursor', args: expect.arrayContaining(['--background', '--approve-mcps']) })
    )
  })

  it('CursorProvider omits --approve-mcps and writes no config file when no tools are attached', async () => {
    mockSpawnPtyAndStream.mockReturnValue(emptyStream())
    const step: InvokeModelStep = { type: 'invoke-model', name: 'agent', model: 'cursor' }

    const provider = new CursorProvider()
    for await (const _ of provider.execute(step, baseContext)) {
      // drain
    }

    await expect(readFile(join(worktreePath, '.cursor', 'mcp.json'), 'utf-8')).rejects.toThrow()
    expect(mockSpawnPtyAndStream).toHaveBeenCalledWith(
      expect.objectContaining({ args: ['--background'] })
    )
  })
})

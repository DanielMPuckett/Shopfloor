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

// CursorProvider's MCP-passthrough behavior moved to
// src/main/__tests__/cursor-provider.test.ts when M5-06 changed its
// invocation from a PTY-driven `cursor --background` to a one-shot
// `cursor-agent -p --output-format json` call — it no longer shares
// spawnPtyAndStream with CodexProvider, so it no longer fits this file.
describe('CodexProvider — MCP server config passthrough', () => {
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
})

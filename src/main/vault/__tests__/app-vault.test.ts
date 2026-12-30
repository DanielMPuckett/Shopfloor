import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyForAWhile } from '../app-vault'
import { usersOfSecrets } from '../users'

const board = vi.hoisted(() => ({ text: '' }))
vi.mock('electron', () => ({
  app: {},
  BrowserWindow: { getAllWindows: () => [] },
  powerMonitor: {},
  safeStorage: {},
  systemPreferences: {},
  clipboard: { writeText: (text: string) => void (board.text = text), readText: () => board.text, clear: () => void (board.text = '') }
}))

describe('a copied value', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('leaves the clipboard after a while', async () => {
    const seconds = await copyForAWhile('hunter2')
    await vi.advanceTimersByTimeAsync((seconds - 1) * 1000)
    expect(board.text).toBe('hunter2')
    // Copying another starts again
    await copyForAWhile('second')
    await vi.advanceTimersByTimeAsync((seconds - 1) * 1000)
    expect(board.text).toBe('second')
    await vi.advanceTimersByTimeAsync(1000)
    expect(board.text).toBe('')
  })

  it('stays away from what the person copied since', async () => {
    const seconds = await copyForAWhile('hunter2')
    board.text = 'a shopping list'
    await vi.advanceTimersByTimeAsync(seconds * 1000)
    expect(board.text).toBe('a shopping list')
  })
})

it('finds each step that names a secret, in every project', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-users-'))
  try {
    writeFileSync(join(dir, 'shopfloor.yaml'), `version: 1
project: { name: shop }
pipelines:
  default:
    steps:
      - { type: run-shell, name: build, command: make }
      - { type: run-shell, name: deploy, command: ./deploy, secrets: { KEY: deploy-key, AGAIN: deploy-key, USER: database/username } }
  other:
    steps: [{ type: custom, name: check, exec: ./check, secrets: { KEY: deploy-key } }]
`)
    const by = { projectId: 'p', project: 'shop' }
    expect(await usersOfSecrets([{ id: 'gone', name: 'gone', path: join(dir, 'gone') }, { id: 'p', name: 'shop', path: dir }])).toEqual([
      { ...by, pipeline: 'default', step: 'deploy', ref: 'deploy-key' },
      { ...by, pipeline: 'default', step: 'deploy', ref: 'database/username' },
      { ...by, pipeline: 'other', step: 'check', ref: 'deploy-key' }
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

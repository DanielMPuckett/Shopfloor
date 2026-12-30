import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

let home: string
vi.mock('os', async (original) => {
  const os = await original<typeof import('os')>()
  return { ...os, homedir: () => home }
})

import { readProvidersConfig, saveProvidersConfig } from '../providers/global-config'

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'shopfloor-config-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }))

it('keeps the rest of the file when one setting changes', () => {
  expect(readProvidersConfig()).toEqual({})
  mkdirSync(join(home, '.shopfloor'))
  writeFileSync(join(home, '.shopfloor', 'config.yaml'), 'channel: beta\n')
  saveProvidersConfig({ ollama: { base_url: 'http://other:1' } })
  saveProvidersConfig({ anthropic: { sign_in: 'subscription' } })
  expect(readProvidersConfig()).toEqual({ ollama: { base_url: 'http://other:1' }, anthropic: { sign_in: 'subscription' } })
  expect(readFileSync(join(home, '.shopfloor', 'config.yaml'), 'utf8')).toContain('channel: beta')
})

it('does not replace a file it cannot read', () => {
  mkdirSync(join(home, '.shopfloor'))
  const path = join(home, '.shopfloor', 'config.yaml')
  writeFileSync(path, 'channel: [beta\n')
  expect(readProvidersConfig()).toEqual({})
  expect(() => saveProvidersConfig({ anthropic: { sign_in: 'subscription' } })).toThrow()
  expect(readFileSync(path, 'utf8')).toBe('channel: [beta\n')
})

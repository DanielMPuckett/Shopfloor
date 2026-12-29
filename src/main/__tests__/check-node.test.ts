import { execSync } from 'child_process'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { withNode } from '../worktree/check-node'

describe('withNode', () => {
  it('lets a check use node on a computer without it', () => {
    // Windows finds cmd.exe itself by PATH.
    const system = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32') : ''
    const env = Object.fromEntries(Object.entries(process.env).map(([key, value]) => [key, /^path$/i.test(key) ? system : value]))
    expect(execSync('node -p "6 * 7"', { env: withNode(env), encoding: 'utf8' }).trim()).toBe('42')
  })

  it("finds the person's own programs first", () => {
    expect(withNode({ PATH: 'mine' }, 'linux').PATH).toMatch(/^mine[:;]./)
    expect(withNode({ Path: 'mine' }, 'win32').PATH).toMatch(/^mine[:;]./)
  })

  it('leaves one path on Windows, where Path and PATH are the same', () => {
    const env = withNode({ Path: 'hidden', PATH: 'used', OTHER: 'x' }, 'win32')
    expect(Object.keys(env).sort()).toEqual(['OTHER', 'PATH'])
    expect(env.PATH).toMatch(/^used[:;]./)
  })
})

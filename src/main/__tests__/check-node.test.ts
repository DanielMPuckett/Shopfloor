import { execSync } from 'child_process'
import { describe, expect, it } from 'vitest'
import { withNode } from '../worktree/check-node'

describe('withNode', () => {
  it('lets a check use node on a computer without it', () => {
    const env = Object.fromEntries(Object.entries(process.env).map(([key, value]) => [key, /^path$/i.test(key) ? '' : value]))
    expect(execSync('node -p "6 * 7"', { env: withNode(env), encoding: 'utf8' }).trim()).toBe('42')
  })

  it("finds the person's own programs first", () => {
    const env = withNode({ Path: 'mine' })
    expect(Object.keys(env)).toEqual(['Path'])
    expect(env['Path']).toMatch(/^mine[:;]./)
  })
})

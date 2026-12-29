import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { git } from '../git'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'shopfloor-git-'))
  execFileSync('git', ['init', '-q', '-b', 'main', dir])
})

afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

describe('git', () => {
  it('fails at once when git says no', async () => {
    await expect(git(dir, 'rev-parse', '--verify', 'nothing')).rejects.toThrow('nothing')
  })

  it('reads the settings of a project while they are replaced again and again', async () => {
    let going = true
    const replacing = (async () => {
      for (let i = 0; going; i++) await git(dir, 'config', 'test.count', String(i)).catch(() => undefined)
    })()
    const read = await Promise.all(Array.from({ length: 20 }, () => git(dir, 'symbolic-ref', 'HEAD')))
    going = false
    await replacing
    expect(new Set(read)).toEqual(new Set(['refs/heads/main\n']))
  })
})

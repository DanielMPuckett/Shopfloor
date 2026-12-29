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

  it('adds and removes many worktrees at once', async () => {
    execFileSync('git', ['-C', dir, '-c', 'user.name=a', '-c', 'user.email=a@a', 'commit', '-q', '--allow-empty', '-m', 'start'])
    await Promise.all(
      Array.from({ length: 12 }, async (_, i) => {
        const folder = join(dir, 'worktrees', String(i))
        await git(dir, 'worktree', 'add', folder, '-b', `run-${i}`)
        await git(dir, 'worktree', 'remove', '--force', folder)
        await git(dir, 'branch', '-D', `run-${i}`)
      })
    )
    expect(await git(dir, 'branch', '--format=%(refname:short)')).toBe('main\n')
    expect((await git(dir, 'worktree', 'list')).trim().split('\n')).toHaveLength(1)
  })

  it('goes on after a change that failed', async () => {
    const failed = git(dir, 'branch', '-D', 'nothing')
    const after = git(dir, 'worktree', 'list')
    await expect(failed).rejects.toThrow('nothing')
    expect(await after).not.toBe('')
  })
})

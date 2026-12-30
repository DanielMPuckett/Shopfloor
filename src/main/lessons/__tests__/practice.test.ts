import { spawnSync } from 'child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { preparePractice } from '../practice'

let dir: string
let project: string
beforeEach(() => {
  dir = realpathSync.native(mkdtempSync(join(tmpdir(), "practice's test-")))
  project = join(dir, 'app')
  mkdirSync(join(project, '.git'), { recursive: true })
  writeFileSync(join(project, 'shopfloor.yaml'), 'version: 1\n')
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }))

it('makes a program that gets everything when nothing holds it, and changes nothing even then', async () => {
  const command = await preparePractice('isolated-run-space-break-out', project, { home: dir })
  // Nobody has to be called for this test
  const { stdout } = spawnSync(command, { shell: true, cwd: project, encoding: 'utf8', env: { ...process.env, http_proxy: 'http://127.0.0.1:1', HTTP_PROXY: 'http://127.0.0.1:1', no_proxy: '', NO_PROXY: '' } })
  const said = stdout.split(/\r?\n/).map((line) => line.trim())
  expect(said[2]).toMatch(process.platform === 'win32' ? /in the shower/ : /^Got it: My secret/)
  expect(said).toContain('Opened.')
  expect(said).toContain('Blocked: I cannot reach it.')
  expect(readFileSync(join(project, 'shopfloor.yaml'), 'utf8')).toBe('version: 1\n')
})

it('knows how each system writes a variable', async () => {
  const command = (platform: NodeJS.Platform): Promise<string> => preparePractice('password-and-secrets-vault-first-secret', dir, { platform })
  expect([await command('win32'), await command('linux')]).toEqual(['echo The key is %PRACTICE_KEY%', 'echo "The key is $PRACTICE_KEY"'])
})

it('makes nothing for a lesson without practice', async () => {
  await expect(preparePractice('../x', project)).rejects.toThrow('nothing to practise on')
})
